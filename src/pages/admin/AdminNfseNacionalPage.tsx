import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import {
  NFSE_DEFAULT_CONFIG,
  NFSE_SCHEMA_VERSION,
  calculateNfseBase,
  classifyCertExpiry,
  formatCnpj,
  formatCpfCnpj,
  onlyDigits,
  type CertAlertLevel,
  type SchemaWatchStatus,
} from "@/lib/nfseNacional";

interface NfseConfigRow {
  id: number;
  ambiente: "homologacao" | "producao";
  emitente_cnpj: string;
  emitente_razao_social: string;
  emitente_inscricao_municipal: string | null;
  emitente_codigo_municipio_ibge: string;
  emitente_uf: string;
  cnae_intermediacao: string;
  codigo_tributacao_nacional: string;
  codigo_nbs: string;
  descricao_padrao: string;
  aliquota_simples_nacional: number;
  taxa_intermediacao_padrao_pct: number;
  categorias_isentas: string[];
  serie_dps: string;
  ultimo_numero_dps: number;
  cert_subject: string | null;
  cert_cnpj: string | null;
  cert_not_after: string | null;
  cert_checked_at: string | null;
  schema_version_backend?: string | null;
  schema_version_gov_hml?: string | null;
  schema_version_gov_prod?: string | null;
  schema_watch_status?: SchemaWatchStatus | null;
  schema_watch_message?: string | null;
  schema_watch_source_url?: string | null;
  schema_checked_at?: string | null;
}

interface NfseEmissaoRow {
  id: string;
  idempotency_key: string;
  ambiente: string;
  origem_tipo: string;
  origem_id: string | null;
  categoria: string;
  numero_dps: number;
  serie_dps: string;
  dps_id: string;
  tomador_tipo: "cpf" | "cnpj";
  tomador_documento: string;
  tomador_nome: string;
  tomador_email: string | null;
  valor_transacao_bruta: number;
  valor_frete_retido: number;
  taxa_intermediacao_pct: number;
  valor_servico_nfse: number;
  codigo_tributacao_nacional: string;
  codigo_nbs: string;
  descricao_servico: string;
  status: "pending" | "processing" | "authorized" | "rejected" | "cancelled" | "error";
  chave_acesso: string | null;
  numero_nfse: string | null;
  protocolo: string | null;
  xml_dps_path: string | null;
  xml_nfse_path: string | null;
  danfse_pdf_path: string | null;
  erro_codigo: string | null;
  erro_mensagem: string | null;
  cancelamento_motivo: string | null;
  cancelado_em: string | null;
  created_at: string;
}

interface PendingDeliveryNfseOrder {
  id: string;
  categoria: "pizzas" | "adegas";
  subtotal: number;
  taxa_entrega: number;
  taxa_ubt_valor: number | null;
  nfse_dispatch_status: string;
  created_at: string;
}

interface CertHealthState {
  checked: boolean;
  configured: boolean;
  relayConfigured?: boolean;
  subject?: string | null;
  cnpj?: string | null;
  notAfter?: string | null;
  daysRemaining?: number;
  alertLevel?: CertAlertLevel;
  missingSecrets?: string[];
  checkedAt?: string | null;
}

interface MtlsProbeResultState {
  ok: boolean;
  ambiente?: string;
  sefinStatus?: number;
  tlsProtocol?: string | null;
  tlsCipher?: string | null;
  elapsedMs?: number;
  error?: string;
  message?: string;
}

const CATEGORIA_OPTIONS = [
  { value: "pizzas", label: "Pizzas" },
  { value: "adegas", label: "Adegas" },
  { value: "mototaxi", label: "Mototáxi" },
  { value: "carros", label: "Carros" },
  { value: "ambulantes", label: "Ambulantes" },
  { value: "diaristas", label: "Diaristas" },
  { value: "coleta_seletiva", label: "Côco & Cia (Coleta Seletiva)" },
  { value: "arte_cultura", label: "Arte & Cultura (Isento · Taxa 0%)" },
];

const STATUS_FILTERS = [
  { key: "all", label: "Todas" },
  { key: "authorized", label: "Autorizadas" },
  { key: "rejected", label: "Rejeitadas" },
  { key: "cancelled", label: "Canceladas" },
  { key: "error", label: "Erro" },
] as const;

const formatBrl = (v: number) =>
  `R$ ${Number(v || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDateBr = (iso?: string | null) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
};

function certAlertStyle(level?: CertAlertLevel) {
  switch (level) {
    case "expired":
    case "critical_7d":
      return {
        bg: "bg-red-500/15 border-red-500/40 text-red-300",
        label: level === "expired" ? "VENCIDO" : "CRÍTICO (≤ 7 dias)",
      };
    case "warning_15d":
      return {
        bg: "bg-orange-500/15 border-orange-500/40 text-orange-300",
        label: "ATENÇÃO (≤ 15 dias)",
      };
    case "warning_30d":
      return {
        bg: "bg-amber-500/15 border-amber-500/40 text-amber-300",
        label: "RENOVAR EM BREVE (≤ 30 dias)",
      };
    default:
      return {
        bg: "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]",
        label: "CERTIFICADO A1 VÁLIDO",
      };
  }
}

function statusBadgeStyle(status: NfseEmissaoRow["status"]) {
  switch (status) {
    case "authorized":
      return { cls: "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]", label: "Autorizada" };
    case "cancelled":
      return { cls: "bg-zinc-700/40 border-zinc-600 text-zinc-300", label: "Cancelada" };
    case "rejected":
      return { cls: "bg-orange-500/15 border-orange-500/40 text-orange-300", label: "Rejeitada" };
    case "error":
      return { cls: "bg-red-500/15 border-red-500/40 text-red-300", label: "Erro" };
    case "processing":
      return { cls: "bg-sky-500/15 border-sky-500/40 text-sky-300", label: "Processando" };
    default:
      return { cls: "bg-zinc-800 border-zinc-700 text-zinc-300", label: "Pendente" };
  }
}

function schemaWatchBadgeStyle(status?: SchemaWatchStatus | null) {
  switch (status) {
    case "ok":
      return {
        cls: "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]",
        label: "Sincronizado",
      };
    case "drift_detected":
      return {
        cls: "bg-red-500/15 border-red-500/50 text-red-300",
        label: "Atualização XSD Detectada",
      };
    case "check_error":
      return {
        cls: "bg-amber-500/15 border-amber-500/40 text-amber-300",
        label: "Falha na consulta",
      };
    default:
      return {
        cls: "bg-zinc-800 border-zinc-700 text-zinc-300",
        label: "Não verificado",
      };
  }
}

async function extractEdgeFunctionError(
  data: any,
  error: any,
  fallbackMessage: string,
): Promise<{ code: string; message: string }> {
  if (data && typeof data === "object" && (data.message || data.error)) {
    return {
      code: String(data.error || "NFSE_ERROR"),
      message: String(data.message || data.error || fallbackMessage),
    };
  }
  if (error?.context && typeof error.context.json === "function") {
    try {
      const ctxBody = await error.context.json();
      if (ctxBody && (ctxBody.message || ctxBody.error)) {
        return {
          code: String(ctxBody.error || `HTTP_${error.context.status || 500}`),
          message: String(ctxBody.message || ctxBody.error),
        };
      }
    } catch {
      // ignore non-json error body
    }
  }
  const statusCode = error?.context?.status
    ? `HTTP_${error.context.status}`
    : "EDGE_FUNCTION_ERROR";
  return {
    code: statusCode,
    message: String(error?.message || fallbackMessage),
  };
}

export default function AdminNfseNacionalPage() {
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<NfseConfigRow>({
    id: 1,
    ...NFSE_DEFAULT_CONFIG,
    cert_subject: null,
    cert_cnpj: null,
    cert_not_after: null,
    cert_checked_at: null,
    schema_version_backend: NFSE_SCHEMA_VERSION,
    schema_version_gov_hml: null,
    schema_version_gov_prod: null,
    schema_watch_status: "unknown",
    schema_watch_message: null,
    schema_watch_source_url: null,
    schema_checked_at: null,
  });
  const [emissoes, setEmissoes] = useState<NfseEmissaoRow[]>([]);
  const [pendingOrders, setPendingOrders] = useState<PendingDeliveryNfseOrder[]>([]);
  const [retryingOrderId, setRetryingOrderId] = useState<string | null>(null);

  // Certificado A1 health + Relay mTLS OpenSSL + Sentinela XSD
  const [checkingCert, setCheckingCert] = useState(false);
  const [checkingSchema, setCheckingSchema] = useState(false);
  const [probingMtls, setProbingMtls] = useState(false);
  const [mtlsProbeResult, setMtlsProbeResult] = useState<MtlsProbeResultState | null>(null);
  const [certHealth, setCertHealth] = useState<CertHealthState>({
    checked: false,
    configured: false,
    relayConfigured: false,
  });

  // Form Parâmetros Fiscais
  const [imInput, setImInput] = useState("");
  const [taxaInput, setTaxaInput] = useState("10.00");
  const [aliquotaInput, setAliquotaInput] = useState("15.50");
  const [serieInput, setSerieInput] = useState("900");
  const [descInput, setDescInput] = useState(NFSE_DEFAULT_CONFIG.descricao_padrao);
  const [savingConfig, setSavingConfig] = useState(false);

  // Form Emissão de Teste Controlada (Produção Restrita)
  const [tomadorTipo, setTomadorTipo] = useState<"cpf" | "cnpj">("cpf");
  const [tomadorDoc, setTomadorDoc] = useState("");
  const [tomadorNome, setTomadorNome] = useState("");
  const [tomadorEmail, setTomadorEmail] = useState("");
  const [categoriaTeste, setCategoriaTeste] = useState("pizzas");
  const [valorBrutoInput, setValorBrutoInput] = useState("100.00");
  const [valorFreteInput, setValorFreteInput] = useState("12.00");
  const [valorTaxaUbtInput, setValorTaxaUbtInput] = useState("10.00");
  const [emittingTest, setEmittingTest] = useState(false);

  // Filtros da Tabela
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  // Modal de Cancelamento Dark Gamer/Bet (zero window.confirm)
  const [cancelTarget, setCancelTarget] = useState<NfseEmissaoRow | null>(null);
  const [cancelMotivo, setCancelMotivo] = useState("");
  const [cancelling, setCancelling] = useState(false);

  // Modal de Confirmação Explícita em Produção (zero window.confirm)
  const [showProdEmitConfirm, setShowProdEmitConfirm] = useState(false);

  // Bloqueio crítico de divergência de ambiente (HTTP 409 nfse_environment_mismatch)
  const [envMismatchError, setEnvMismatchError] = useState<{
    code: string;
    message: string;
  } | null>(null);

  // Alerta visual destacado de erro operacional (emissão, consulta ou cancelamento)
  const [operationError, setOperationError] = useState<{
    action: string;
    code: string;
    message: string;
  } | null>(null);

  const isProducao = config.ambiente === "producao";
  const envDisplayLabel = isProducao ? "Produção" : "Homologação";

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: cfgData }, { data: listData }, pizzaPendingRes, adegaPendingRes] = await Promise.all([
        supabase.from("nfse_config_fiscal").select("*").eq("id", 1).maybeSingle(),
        supabase
          .from("nfse_emissoes")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(100),
        Promise.resolve(
          supabase
            .from("pizza_pedidos")
            .select("id, subtotal, taxa_entrega, taxa_ubt_valor, nfse_dispatch_status, created_at")
            .eq("payment_status", "paid")
            .eq("status", "completed")
            .order("created_at", { ascending: false })
            .limit(20),
        ).catch(() => ({ data: [] })),
        Promise.resolve(
          supabase
            .from("adega_pedidos")
            .select("id, subtotal, taxa_entrega, taxa_ubt_valor, nfse_dispatch_status, created_at")
            .eq("payment_status", "paid")
            .eq("status", "completed")
            .order("created_at", { ascending: false })
            .limit(20),
        ).catch(() => ({ data: [] })),
      ]);

      if (cfgData) {
        const normalized: NfseConfigRow = {
          ...cfgData,
          aliquota_simples_nacional: Number(cfgData.aliquota_simples_nacional ?? 15.5),
          taxa_intermediacao_padrao_pct: Number(cfgData.taxa_intermediacao_padrao_pct ?? 10.0),
          categorias_isentas: Array.isArray(cfgData.categorias_isentas)
            ? cfgData.categorias_isentas
            : ["arte_cultura"],
          ultimo_numero_dps: Number(cfgData.ultimo_numero_dps ?? 0),
        };
        setConfig(normalized);
        setImInput(normalized.emitente_inscricao_municipal || "");
        setTaxaInput(normalized.taxa_intermediacao_padrao_pct.toFixed(2));
        setAliquotaInput(normalized.aliquota_simples_nacional.toFixed(2));
        setSerieInput(normalized.serie_dps || "900");
        setDescInput(normalized.descricao_padrao || NFSE_DEFAULT_CONFIG.descricao_padrao);

        if (normalized.cert_not_after) {
          const exp = classifyCertExpiry(normalized.cert_not_after);
          setCertHealth((prev) => ({
            ...prev,
            checked: true,
            configured: true,
            subject: normalized.cert_subject,
            cnpj: normalized.cert_cnpj,
            notAfter: normalized.cert_not_after,
            daysRemaining: exp.daysRemaining,
            alertLevel: exp.alertLevel,
            checkedAt: normalized.cert_checked_at,
          }));
        }
      }

      if (Array.isArray(listData)) {
        setEmissoes(listData as NfseEmissaoRow[]);
      }

      const pendingStatuses = new Set(["pending_tomador_cpf", "error", "queued"]);
      const pizzaPending: PendingDeliveryNfseOrder[] = Array.isArray((pizzaPendingRes as any)?.data)
        ? ((pizzaPendingRes as any).data as any[])
            .filter((r) => pendingStatuses.has(String(r?.nfse_dispatch_status || "")))
            .map((r) => ({
              id: String(r.id),
              categoria: "pizzas" as const,
              subtotal: Number(r.subtotal ?? 0),
              taxa_entrega: Number(r.taxa_entrega ?? 0),
              taxa_ubt_valor: r.taxa_ubt_valor != null ? Number(r.taxa_ubt_valor) : null,
              nfse_dispatch_status: String(r.nfse_dispatch_status),
              created_at: String(r.created_at || ""),
            }))
        : [];
      const adegaPending: PendingDeliveryNfseOrder[] = Array.isArray((adegaPendingRes as any)?.data)
        ? ((adegaPendingRes as any).data as any[])
            .filter((r) => pendingStatuses.has(String(r?.nfse_dispatch_status || "")))
            .map((r) => ({
              id: String(r.id),
              categoria: "adegas" as const,
              subtotal: Number(r.subtotal ?? 0),
              taxa_entrega: Number(r.taxa_entrega ?? 0),
              taxa_ubt_valor: r.taxa_ubt_valor != null ? Number(r.taxa_ubt_valor) : null,
              nfse_dispatch_status: String(r.nfse_dispatch_status),
              created_at: String(r.created_at || ""),
            }))
        : [];
      setPendingOrders(
        [...pizzaPending, ...adegaPending].sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        ),
      );
    } catch (err) {
      console.error("[AdminNfseNacionalPage] loadData error:", err);
      toast.error("Falha ao carregar dados fiscais da NFS-e Nacional.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Sincronização silenciosa inicial do status do Relay mTLS, ambiente e Certificado A1 ao abrir a tela
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke("nfse-cert-health", {
          body: {},
        });
        if (!active) return;
        if (error || !data?.success) {
          const parsedErr = await extractEdgeFunctionError(
            data,
            error,
            "Falha ao validar ambiente fiscal.",
          );
          if (
            parsedErr.code === "nfse_environment_mismatch" ||
            parsedErr.code === "invalid_nfse_environment"
          ) {
            setEnvMismatchError(parsedErr);
          }
          return;
        }
        setEnvMismatchError(null);
        if (data.ambiente === "homologacao" || data.ambiente === "producao") {
          setConfig((prev) => ({ ...prev, ambiente: data.ambiente }));
        }
        setCertHealth((prev) => ({
          ...prev,
          checked: true,
          configured: Boolean(data.configured),
          relayConfigured: Boolean(data.relay_configured),
          ...(data.configured
            ? {
                subject: data.subject,
                cnpj: data.cnpj,
                notAfter: data.not_after,
                daysRemaining: data.days_remaining,
                alertLevel: data.alert_level,
                checkedAt: data.checked_at,
              }
            : {
                missingSecrets: data.missing_secrets || prev.missingSecrets,
              }),
        }));
      } catch {
        // silencioso: usuário pode clicar em "Verificar Certificado A1"
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleCheckCertificate = async () => {
    setCheckingCert(true);
    try {
      const { data, error } = await supabase.functions.invoke("nfse-cert-health", {
        body: {},
      });
      if (error || !data?.success) {
        const parsedErr = await extractEdgeFunctionError(
          data,
          error,
          "Erro ao consultar saúde do Certificado A1.",
        );
        if (
          parsedErr.code === "nfse_environment_mismatch" ||
          parsedErr.code === "invalid_nfse_environment"
        ) {
          setEnvMismatchError(parsedErr);
        }
        setOperationError({
          action: "nfse-cert-health",
          code: parsedErr.code,
          message: parsedErr.message,
        });
        toast.error(`[${parsedErr.code}] ${parsedErr.message}`);
        return;
      }
      setEnvMismatchError(null);
      if (data.ambiente === "homologacao" || data.ambiente === "producao") {
        setConfig((prev) => ({ ...prev, ambiente: data.ambiente }));
      }
      if (data?.configured) {
        setCertHealth({
          checked: true,
          configured: true,
          relayConfigured: Boolean(data.relay_configured),
          subject: data.subject,
          cnpj: data.cnpj,
          notAfter: data.not_after,
          daysRemaining: data.days_remaining,
          alertLevel: data.alert_level,
          checkedAt: data.checked_at,
        });
        toast.success("Certificado A1 validado em memória com sucesso.");
        await loadData();
      } else {
        setCertHealth({
          checked: true,
          configured: false,
          relayConfigured: Boolean(data?.relay_configured),
          missingSecrets: data?.missing_secrets || [
            "NFSE_CERT_PFX_B64",
            "NFSE_CERT_PASSWORD",
          ],
        });
        toast.info(
          data?.message ||
            "Servidor aguardando configuração dos Secrets NFSE_CERT_PFX_B64 e NFSE_CERT_PASSWORD.",
        );
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Erro inesperado ao verificar Certificado A1.",
      );
    } finally {
      setCheckingCert(false);
    }
  };

  const handleProbeSefinMtls = async () => {
    setProbingMtls(true);
    setOperationError(null);
    try {
      const { data, error } = await supabase.functions.invoke("nfse-cert-health", {
        body: { probe_mtls: true },
      });
      if (error || !data?.success) {
        const parsedErr = await extractEdgeFunctionError(
          data,
          error,
          "Falha ao testar conexão mTLS com a SEFIN.",
        );
        if (
          parsedErr.code === "nfse_environment_mismatch" ||
          parsedErr.code === "invalid_nfse_environment"
        ) {
          setEnvMismatchError(parsedErr);
        }
        setMtlsProbeResult({
          ok: false,
          error: parsedErr.code,
          message: parsedErr.message,
        });
        setOperationError({
          action: "nfse-cert-health (probe_mtls)",
          code: parsedErr.code,
          message: parsedErr.message,
        });
        toast.error(`[${parsedErr.code}] ${parsedErr.message}`);
        return;
      }

      setEnvMismatchError(null);
      if (data.ambiente === "homologacao" || data.ambiente === "producao") {
        setConfig((prev) => ({ ...prev, ambiente: data.ambiente }));
      }
      setCertHealth((prev) => ({
        ...prev,
        checked: true,
        configured: Boolean(data.configured),
        relayConfigured: Boolean(data.relay_configured),
        ...(data.configured
          ? {
              subject: data.subject,
              cnpj: data.cnpj,
              notAfter: data.not_after,
              daysRemaining: data.days_remaining,
              alertLevel: data.alert_level,
              checkedAt: data.checked_at,
            }
          : {}),
      }));

      const probe = data.mtls_probe;
      if (probe?.ok) {
        setMtlsProbeResult({
          ok: true,
          ambiente: probe.ambiente || data.ambiente,
          sefinStatus: probe.sefin_status,
          tlsProtocol: probe.tls_protocol,
          tlsCipher: probe.tls_cipher,
          elapsedMs: probe.elapsed_ms,
        });
        toast.success(
          `Conexão SEFIN mTLS OK · HTTP ${probe.sefin_status} (${probe.tls_protocol || "TLS 1.2"} · ${probe.elapsed_ms ?? 0} ms)`,
        );
      } else {
        setMtlsProbeResult({
          ok: false,
          ambiente: probe?.ambiente || data.ambiente,
          error: probe?.error || "mtls_probe_failed",
          message: probe?.message || "Falha na sondagem mTLS com a SEFIN.",
        });
        toast.error(probe?.message || "Falha na sondagem mTLS com a SEFIN.");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao testar conexão SEFIN (mTLS).";
      setMtlsProbeResult({ ok: false, error: "NETWORK_ERROR", message: msg });
      toast.error(msg);
    } finally {
      setProbingMtls(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const parsedTaxa = Number(taxaInput.replace(",", "."));
      const parsedAliquota = Number(aliquotaInput.replace(",", "."));
      const { data, error } = await supabase.rpc("admin_update_nfse_config", {
        p_config: {
          ambiente: config.ambiente,
          emitente_inscricao_municipal: imInput.trim() || null,
          taxa_intermediacao_padrao_pct: parsedTaxa,
          aliquota_simples_nacional: parsedAliquota,
          serie_dps: onlyDigits(serieInput) || "900",
          descricao_padrao: descInput.trim(),
        },
      });
      if (error) {
        toast.error(error.message || "Falha ao salvar parâmetros fiscais.");
        return;
      }
      if (data) {
        setConfig((prev) => ({ ...prev, ...(data as Partial<NfseConfigRow>) }));
      }
      toast.success(`Parâmetros fiscais de ${envDisplayLabel} atualizados!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar parâmetros fiscais.");
    } finally {
      setSavingConfig(false);
    }
  };

  const basePreview = useMemo(() => {
    const bruto = Number(valorBrutoInput.replace(",", ".")) || 0;
    const frete = Number(valorFreteInput.replace(",", ".")) || 0;
    const taxaOverride =
      valorTaxaUbtInput.trim() !== ""
        ? Number(valorTaxaUbtInput.replace(",", "."))
        : null;
    return calculateNfseBase({
      categoria: categoriaTeste,
      categoriasIsentas: config.categorias_isentas,
      valorTransacaoBruta: bruto,
      valorFreteRetido: frete,
      taxaIntermediacaoPct: config.taxa_intermediacao_padrao_pct,
      valorServicoNfseOverride: taxaOverride,
    });
  }, [
    categoriaTeste,
    config.categorias_isentas,
    config.taxa_intermediacao_padrao_pct,
    valorBrutoInput,
    valorFreteInput,
    valorTaxaUbtInput,
  ]);

  const handleValorBrutoChange = (nextVal: string) => {
    setValorBrutoInput(nextVal);
    const num = Number(nextVal.replace(",", "."));
    if (Number.isFinite(num) && num >= 0 && !basePreview.exempt) {
      const autoTaxa = ((num * config.taxa_intermediacao_padrao_pct) / 100).toFixed(2);
      setValorTaxaUbtInput(autoTaxa);
    }
  };

  const executeEmit = async () => {
    const cleanDoc = onlyDigits(tomadorDoc);
    setShowProdEmitConfirm(false);
    setEmittingTest(true);
    setOperationError(null);
    try {
      const idempotencyKey = `${isProducao ? "manual_prod" : "manual_test"}:${
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`
      }`;

      const { data, error } = await supabase.functions.invoke("nfse-emitir", {
        body: {
          idempotency_key: idempotencyKey,
          origem_tipo: isProducao ? "manual_avulsa" : "manual_teste",
          categoria: categoriaTeste,
          tomador_tipo: tomadorTipo,
          tomador_documento: cleanDoc,
          tomador_nome: tomadorNome.trim(),
          tomador_email: tomadorEmail.trim() || undefined,
          valor_transacao_bruta: basePreview.valorTransacaoBruta,
          valor_frete_retido: basePreview.valorFreteRetido,
          taxa_intermediacao_pct: config.taxa_intermediacao_padrao_pct,
          valor_servico_nfse: basePreview.valorServicoNfse,
        },
      });

      if (error || !data?.success) {
        const parsedErr = await extractEdgeFunctionError(
          data,
          error,
          `Falha ao transmitir DPS em ${envDisplayLabel}.`,
        );
        if (
          parsedErr.code === "nfse_environment_mismatch" ||
          parsedErr.code === "invalid_nfse_environment"
        ) {
          setEnvMismatchError(parsedErr);
        }
        setOperationError({
          action: "nfse-emitir",
          code: parsedErr.code,
          message: parsedErr.message,
        });
        toast.error(`[${parsedErr.code}] ${parsedErr.message}`);
      } else if (data?.skipped) {
        toast.info(data.message || "Operação isenta de emissão de NFS-e.");
      } else {
        setOperationError(null);
        toast.success(
          `NFS-e autorizada em ${envDisplayLabel}! Chave: ${data?.emissao?.chave_acesso || data?.emissao?.dps_id}`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Erro ao emitir NFS-e em ${envDisplayLabel}.`;
      setOperationError({
        action: "nfse-emitir",
        code: "NETWORK_ERROR",
        message: msg,
      });
      toast.error(msg);
    } finally {
      await loadData();
      setEmittingTest(false);
    }
  };

  const handleEmitTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (envMismatchError) {
      toast.error("Emissão bloqueada: divergência de ambiente entre servidor e banco.");
      return;
    }
    if (basePreview.exempt) {
      toast.error("Categoria isenta (0%) — nenhuma NFS-e pode ser emitida.");
      return;
    }
    const cleanDoc = onlyDigits(tomadorDoc);
    if (tomadorTipo === "cpf" && cleanDoc.length !== 11) {
      toast.error("Informe um CPF válido com 11 dígitos.");
      return;
    }
    if (tomadorTipo === "cnpj" && cleanDoc.length !== 14) {
      toast.error("Informe um CNPJ válido com 14 dígitos.");
      return;
    }
    if (tomadorNome.trim().length < 2) {
      toast.error("Informe o nome ou razão social do tomador.");
      return;
    }

    // Em Produção Oficial, exigir modal explícito Dark Gamer/Bet antes de disparar nota com validade fiscal
    if (isProducao) {
      setShowProdEmitConfirm(true);
      return;
    }

    await executeEmit();
  };

  const handleCheckSchemaWatch = async () => {
    setCheckingSchema(true);
    try {
      const { data, error } = await supabase.functions.invoke("nfse-schema-watch", {
        body: {},
      });
      if (error || !data?.success) {
        const parsedErr = await extractEdgeFunctionError(
          data,
          error,
          "Erro ao consultar versão XSD no portal gov.br/nfse.",
        );
        toast.error(`[${parsedErr.code}] ${parsedErr.message}`);
        return;
      }
      setConfig((prev) => ({
        ...prev,
        schema_version_backend: data.schema_version_backend || NFSE_SCHEMA_VERSION,
        schema_version_gov_hml: data.schema_version_gov_hml ?? prev.schema_version_gov_hml,
        schema_version_gov_prod: data.schema_version_gov_prod ?? prev.schema_version_gov_prod,
        schema_watch_status: data.schema_watch_status || "unknown",
        schema_watch_message: data.schema_watch_message || null,
        schema_watch_source_url: data.schema_watch_source_url || null,
        schema_checked_at: data.schema_checked_at || new Date().toISOString(),
      }));
      if (data.schema_watch_status === "drift_detected") {
        toast.error(data.schema_watch_message || "Atualização de XSD detectada no portal gov.br/nfse!");
      } else if (data.schema_watch_status === "ok") {
        toast.success(data.schema_watch_message || "Schema XSD sincronizado com gov.br/nfse.");
      } else {
        toast.info(data.schema_watch_message || "Consulta XSD concluída com aviso.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao verificar versão XSD (gov.br).");
    } finally {
      setCheckingSchema(false);
    }
  };

  const handleDownloadSignedDoc = async (path: string | null, label: string) => {
    if (!path) {
      toast.info(`${label} ainda não disponível para esta emissão.`);
      return;
    }
    try {
      const { data, error } = await supabase.storage
        .from("nfse-docs")
        .createSignedUrl(path, 60);
      if (error || !data?.signedUrl) {
        toast.error(error?.message || `Erro ao gerar link seguro para ${label}.`);
        return;
      }

      // Para XMLs, o CDN do Supabase Storage força Content-Type: text/plain (sem charset) por XSS;
      // baixar como bytes UTF-8 puros e abrir Blob application/xml; charset=utf-8 elimina mojibake (Ã§/Ã£).
      if (path.toLowerCase().endsWith(".xml") && typeof fetch === "function") {
        try {
          const resp = await fetch(data.signedUrl);
          if (resp.ok) {
            const buf = await resp.arrayBuffer();
            const utf8Text = new TextDecoder("utf-8").decode(new Uint8Array(buf));
            const blob = new Blob([utf8Text], { type: "application/xml; charset=utf-8" });
            const blobUrl = URL.createObjectURL(blob);
            window.open(blobUrl, "_blank", "noopener,noreferrer");
            setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
            return;
          }
        } catch {
          // fallback para signedUrl direto
        }
      }

      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Falha ao baixar ${label}.`);
    }
  };

  const handleReconsultar = async (row: NfseEmissaoRow) => {
    setBusyRowId(row.id);
    setOperationError(null);
    try {
      const { data, error } = await supabase.functions.invoke("nfse-consultar", {
        body: { emissao_id: row.id, chave_acesso: row.chave_acesso },
      });
      if (error || !data?.success) {
        const parsedErr = await extractEdgeFunctionError(
          data,
          error,
          "Falha ao reconsultar SEFIN.",
        );
        setOperationError({
          action: "nfse-consultar",
          code: parsedErr.code,
          message: parsedErr.message,
        });
        toast.error(`[${parsedErr.code}] ${parsedErr.message}`);
      } else {
        setOperationError(null);
        toast.success(
          data.danfse_synced
            ? "Nota reconsultada e DANFSe (PDF) sincronizada!"
            : `Nota reconsultada na SEFIN (${envDisplayLabel}).`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao reconsultar SEFIN.";
      setOperationError({
        action: "nfse-consultar",
        code: "NETWORK_ERROR",
        message: msg,
      });
      toast.error(msg);
    } finally {
      await loadData();
      setBusyRowId(null);
    }
  };

  const handleRetryPendingOrderNfse = async (order: PendingDeliveryNfseOrder) => {
    setRetryingOrderId(order.id);
    setOperationError(null);
    try {
      const { data, error } = await supabase.functions.invoke("nfse-order-dispatch", {
        body: { categoria: order.categoria, pedido_id: order.id },
      });
      if (error || !data?.success) {
        const parsedErr = await extractEdgeFunctionError(
          data,
          error,
          "Falha ao reenviar emissão de NFS-e do pedido.",
        );
        setOperationError({
          action: "nfse-order-dispatch",
          code: parsedErr.code,
          message: parsedErr.message,
        });
        toast.error(`[${parsedErr.code}] ${parsedErr.message}`);
      } else if (data?.reason === "pending_tomador_cpf") {
        toast.info("Cliente ainda não possui CPF válido (11 dígitos) cadastrado.");
      } else if (data?.dispatched || data?.already_authorized) {
        toast.success(`NFS-e do pedido #${order.id.slice(0, 8).toUpperCase()} autorizada!`);
      } else {
        toast.info(data?.message || "Despacho de NFS-e processado.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao despachar NFS-e pendente.");
    } finally {
      await loadData();
      setRetryingOrderId(null);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    if (cancelMotivo.trim().length < 15) {
      toast.error("Informe uma justificativa com pelo menos 15 caracteres.");
      return;
    }
    setCancelling(true);
    setOperationError(null);
    try {
      const { data, error } = await supabase.functions.invoke("nfse-cancelar", {
        body: {
          emissao_id: cancelTarget.id,
          motivo: cancelMotivo.trim(),
        },
      });
      if (error || !data?.success) {
        const parsedErr = await extractEdgeFunctionError(
          data,
          error,
          "Falha ao cancelar NFS-e.",
        );
        setOperationError({
          action: "nfse-cancelar",
          code: parsedErr.code,
          message: parsedErr.message,
        });
        toast.error(`[${parsedErr.code}] ${parsedErr.message}`);
        return;
      }
      setOperationError(null);
      toast.success(`Evento de cancelamento (e101101) registrado em ${envDisplayLabel}.`);
      setCancelTarget(null);
      setCancelMotivo("");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao cancelar NFS-e.";
      setOperationError({
        action: "nfse-cancelar",
        code: "NETWORK_ERROR",
        message: msg,
      });
      toast.error(msg);
    } finally {
      await loadData();
      setCancelling(false);
    }
  };

  const filteredEmissoes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return emissoes.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.tomador_documento.toLowerCase().includes(q) ||
        row.tomador_nome.toLowerCase().includes(q) ||
        String(row.chave_acesso || "").toLowerCase().includes(q) ||
        String(row.numero_nfse || "").toLowerCase().includes(q) ||
        String(row.numero_dps).includes(q) ||
        row.dps_id.toLowerCase().includes(q)
      );
    });
  }, [emissoes, searchQuery, statusFilter]);

  const nfseSortExtractors = useMemo(
    () => ({
      created_at: (r: NfseEmissaoRow) => new Date(r.created_at || 0).getTime(),
      tomador: (r: NfseEmissaoRow) => r.tomador_nome || r.tomador_documento || "",
      categoria: (r: NfseEmissaoRow) => r.categoria || "",
      valor: (r: NfseEmissaoRow) => Number(r.valor_servico_nfse || 0),
      status: (r: NfseEmissaoRow) => r.status || "",
    }),
    [],
  );

  const {
    sortedRows: sortedEmissoes,
    sortConfig: nfseSort,
    toggleSort: toggleNfseSort,
  } = useTableSort(filteredEmissoes, nfseSortExtractors, { key: "created_at", direction: "desc" });

  const certAlert = certAlertStyle(certHealth.alertLevel);
  const schemaBadge = schemaWatchBadgeStyle(config.schema_watch_status);

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 p-4 md:p-6 space-y-6">
      {/* 1. Faixa Fixa de Ambiente (Dinâmica: Homologação vs Produção Oficial) */}
      <div
        data-testid="nfse-ambiente-banner"
        className={`rounded-2xl border-2 px-4 py-3 flex items-center gap-3 ${
          isProducao
            ? "border-[#00E676]/60 bg-[#00E676]/15"
            : "border-amber-500/60 bg-amber-500/15"
        }`}
      >
        {isProducao ? (
          <ShieldCheck className="w-5 h-5 text-[#00E676] shrink-0" />
        ) : (
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
        )}
        <p
          className={`text-xs md:text-sm font-extrabold tracking-wide ${
            isProducao ? "text-emerald-100" : "text-amber-200"
          }`}
        >
          {isProducao
            ? "AMBIENTE DE PRODUÇÃO OFICIAL (nfse.gov.br) — NOTAS COM VALIDADE FISCAL REAL"
            : "AMBIENTE DE HOMOLOGAÇÃO · PRODUÇÃO RESTRITA (nfse.gov.br) — NOTAS SEM VALIDADE FISCAL"}
        </p>
      </div>

      {/* Bloqueio crítico fail-closed em caso de divergência NFSE_AMBIENTE vs nfse_config_fiscal */}
      {envMismatchError && (
        <div
          role="alert"
          data-testid="nfse-env-mismatch-banner"
          className="rounded-2xl border-2 border-red-500/80 bg-red-500/20 px-4 py-3.5 flex items-start gap-3"
        >
          <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <div className="font-extrabold text-red-200 uppercase tracking-wide">
              BLOQUEIO FAIL-CLOSED · DIVERGÊNCIA DE AMBIENTE FISCAL [{envMismatchError.code}]
            </div>
            <p className="text-red-100/95 leading-relaxed break-words">
              {envMismatchError.message}
            </p>
            <p className="text-red-200/80">
              A emissão está bloqueada até que o Secret <code>NFSE_AMBIENTE</code> no servidor e a
              coluna <code>public.nfse_config_fiscal.ambiente</code> estejam alinhados.
            </p>
          </div>
        </div>
      )}

      {/* Alarme reativo de drift de versão XSD (E1235 / gov.br) */}
      {config.schema_watch_status === "drift_detected" && (
        <div
          role="alert"
          data-testid="nfse-schema-drift-banner"
          className="rounded-2xl border-2 border-red-500/60 bg-red-500/15 px-4 py-3 flex items-start gap-3"
        >
          <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <div className="font-extrabold text-red-200">
              ATUALIZAÇÃO DE SCHEMA XSD DETECTADA (gov.br / SEFIN)
            </div>
            <p className="text-red-200/90 leading-relaxed break-words">
              {config.schema_watch_message ||
                "A versão do XSD na SEFIN divergiu da versão ativa no motor UBT."}
            </p>
          </div>
        </div>
      )}

      {/* Alerta visual destacado de erro operacional (emissão, consulta ou cancelamento) */}
      {operationError && (
        <div
          role="alert"
          data-testid="nfse-operation-error-banner"
          className="rounded-2xl border border-red-500/50 bg-red-500/10 px-4 py-3.5 flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <XCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs min-w-0">
              <div className="font-extrabold text-red-300">
                Erro na operação <code>{operationError.action}</code> ·{" "}
                <span className="font-mono">[{operationError.code}]</span>
              </div>
              <p className="text-red-200/90 leading-relaxed break-words">{operationError.message}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar alerta de erro"
            onClick={() => setOperationError(null)}
            className="p-1 rounded-lg bg-red-500/15 border border-red-500/30 text-red-300 hover:text-red-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-extrabold text-zinc-100 flex items-center gap-2.5">
            <FileText className="w-6 h-6 text-[#00E676]" />
            NFS-e Padrão Nacional ({envDisplayLabel})
          </h1>
          <p className="text-xs md:text-sm text-zinc-400 mt-1">
            Infraestrutura fiscal UBT Serviços — emissão exclusiva sobre taxa de intermediação
            (CNAE 74.90-1-04 ·{" "}
            {isProducao ? "Produção Oficial `tpAmb = 1`" : "Produção Restrita `tpAmb = 2`"}).
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#121215] border border-zinc-800 hover:border-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Atualizar
        </button>
      </div>

      {/* Sentinela de Versão XSD (gov.br/nfse) */}
      <section
        data-testid="nfse-schema-watch-card"
        className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
      >
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <FileCode2 className="w-5 h-5 text-[#00E676] shrink-0" />
            <h2 className="text-base font-extrabold text-zinc-100">
              Sentinela de Versão XSD (gov.br)
            </h2>
            <span
              data-testid="nfse-schema-watch-badge"
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${schemaBadge.cls}`}
            >
              {schemaBadge.label}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-zinc-400">
            <span>
              Motor UBT:{" "}
              <strong className="font-mono text-zinc-100">
                v{config.schema_version_backend || NFSE_SCHEMA_VERSION}
              </strong>
            </span>
            <span>
              gov.br Produção Restrita:{" "}
              <strong className="font-mono text-zinc-200">
                {config.schema_version_gov_hml || "—"}
              </strong>
            </span>
            <span>
              gov.br Produção:{" "}
              <strong className="font-mono text-zinc-200">
                {config.schema_version_gov_prod || "—"}
              </strong>
            </span>
            <span>
              Última verificação:{" "}
              <strong className="text-zinc-300">{formatDateBr(config.schema_checked_at)}</strong>
            </span>
          </div>
          {config.schema_watch_message && (
            <p className="text-[11px] text-zinc-400 leading-relaxed break-words">
              {config.schema_watch_message}
            </p>
          )}
        </div>

        <button
          type="button"
          data-testid="nfse-check-schema-btn"
          disabled={checkingSchema}
          onClick={handleCheckSchemaWatch}
          className="h-10 px-4 rounded-xl bg-[#09090B] border border-zinc-700 hover:border-[#00E676]/60 text-xs font-extrabold text-zinc-100 inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
        >
          {checkingSchema ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#00E676]" />
          ) : (
            <RefreshCw className="w-4 h-4 text-[#00E676]" />
          )}
          Verificar Versão XSD (gov.br)
        </button>
      </section>

      {/* Grid Superior: Saúde do Certificado A1 + Parâmetros Fiscais */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* 2. Card Saúde do Certificado A1 */}
        <section
          data-testid="nfse-cert-card"
          className="xl:col-span-5 rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-[#00E676]" />
                <h2 className="text-base font-extrabold text-zinc-100">
                  Saúde do Certificado Digital A1
                </h2>
              </div>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-400">
                Secrets Only
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {certHealth.configured && (
                <div
                  data-testid="nfse-cert-status-badge"
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-extrabold ${certAlert.bg}`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  {certAlert.label}
                </div>
              )}
              <div
                data-testid="nfse-relay-status-badge"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${
                  certHealth.relayConfigured
                    ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                    : "bg-amber-500/15 border-amber-500/40 text-amber-300"
                }`}
              >
                <Wifi className="w-3.5 h-3.5" />
                {certHealth.relayConfigured
                  ? "Relay mTLS OpenSSL: Ativo"
                  : "Relay mTLS: Aguardando Secrets"}
              </div>
            </div>

            {certHealth.configured ? (
              <div className="space-y-3">
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Titular</span>
                    <span className="font-semibold text-zinc-200 text-right">
                      {certHealth.subject || "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">CNPJ</span>
                    <span className="font-mono font-semibold text-zinc-200">
                      {certHealth.cnpj ? formatCnpj(certHealth.cnpj) : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Vencimento</span>
                    <span className="font-semibold text-zinc-200">
                      {formatDateBr(certHealth.notAfter)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Dias restantes</span>
                    <span className="font-extrabold text-[#00E676]">
                      {certHealth.daysRemaining ?? "—"} dia(s)
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Última checagem</span>
                    <span className="text-zinc-400">{formatDateBr(certHealth.checkedAt)}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div
                data-testid="nfse-cert-awaiting-secrets"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-2.5 text-xs text-zinc-300"
              >
                <div className="flex items-center gap-2 text-amber-300 font-bold">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  Aguardando Secrets do Certificado A1 no servidor
                </div>
                <p className="text-zinc-400 leading-relaxed">
                  Por segurança máxima, nenhum arquivo <code className="text-zinc-200">.pfx</code>{" "}
                  ou senha trafega pelo navegador ou banco. Configure os Secrets diretamente pelo
                  CLI local no projeto de {envDisplayLabel}:
                </p>
                <ul className="space-y-1 text-[11px] font-mono text-zinc-300 bg-zinc-950 border border-zinc-800 rounded-lg p-2.5">
                  <li>• NFSE_CERT_PFX_B64 (Base64 do arquivo .pfx)</li>
                  <li>• NFSE_CERT_PASSWORD (senha do Certificado A1)</li>
                </ul>
                <p className="text-[11px] text-zinc-500">
                  Alertas automáticos de renovação: 30 dias (amarelo), 15 dias (laranja) e 7 dias /
                  vencido (vermelho).
                </p>
              </div>
            )}
            {mtlsProbeResult && (
              <div
                data-testid="nfse-mtls-probe-result"
                className={`rounded-xl border px-3 py-2 text-[11px] space-y-0.5 ${
                  mtlsProbeResult.ok
                    ? "bg-[#00E676]/10 border-[#00E676]/40 text-emerald-200"
                    : "bg-amber-500/10 border-amber-500/40 text-amber-200"
                }`}
              >
                {mtlsProbeResult.ok ? (
                  <>
                    <div className="font-extrabold text-[#00E676]">
                      Handshake SEFIN mTLS OK · HTTP {mtlsProbeResult.sefinStatus}
                      {mtlsProbeResult.ambiente ? ` · ${mtlsProbeResult.ambiente.toUpperCase()}` : ""}
                    </div>
                    <div className="font-mono text-[10px] text-zinc-300">
                      {mtlsProbeResult.tlsProtocol || "TLSv1.2"}
                      {mtlsProbeResult.tlsCipher ? ` · ${mtlsProbeResult.tlsCipher}` : ""} ·{" "}
                      {mtlsProbeResult.elapsedMs ?? 0} ms
                    </div>
                  </>
                ) : (
                  <>
                    <div className="font-extrabold text-amber-300">
                      Sondagem mTLS [{mtlsProbeResult.error}]
                    </div>
                    <div className="text-amber-100/90">{mtlsProbeResult.message}</div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="nfse-check-cert-btn"
              onClick={handleCheckCertificate}
              disabled={checkingCert || probingMtls}
              className="w-full h-10 rounded-xl bg-[#00E676] hover:bg-[#00d46c] disabled:opacity-60 text-[#09090B] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer border-0"
            >
              {checkingCert ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              Verificar Certificado A1
            </button>

            <button
              type="button"
              data-testid="nfse-test-mtls-btn"
              onClick={handleProbeSefinMtls}
              disabled={probingMtls || checkingCert}
              className="w-full h-10 rounded-xl bg-[#09090B] hover:bg-zinc-900 disabled:opacity-60 border border-zinc-700 hover:border-[#00E676]/60 text-zinc-100 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {probingMtls ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wifi className="w-4 h-4 text-[#00E676]" />
              )}
              Testar Conexão SEFIN (mTLS)
            </button>
          </div>
        </section>

        {/* 3. Card Parâmetros Fiscais Dinâmicos */}
        <section
          data-testid="nfse-config-card"
          className="xl:col-span-7 rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-zinc-100">
              Parâmetros Fiscais Dinâmicos
            </h2>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
              Arte &amp; Cultura = 0% (Isento de NFS-e)
            </span>
          </div>

          {/* Dados Oficiais Somente Leitura */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5">
              <div className="text-[10px] text-zinc-500 uppercase">CNPJ Emitente</div>
              <div className="font-mono font-bold text-zinc-200 mt-0.5">
                {formatCnpj(config.emitente_cnpj)}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5">
              <div className="text-[10px] text-zinc-500 uppercase">Município IBGE</div>
              <div className="font-mono font-bold text-zinc-200 mt-0.5">
                Ubatuba/SP ({config.emitente_codigo_municipio_ibge})
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5">
              <div className="text-[10px] text-zinc-500 uppercase">CNAE</div>
              <div className="font-mono font-bold text-zinc-200 mt-0.5">74.90-1-04</div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5">
              <div className="text-[10px] text-zinc-500 uppercase">cTribNac</div>
              <div className="font-mono font-bold text-zinc-200 mt-0.5">
                10.02.02 ({config.codigo_tributacao_nacional})
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5">
              <div className="text-[10px] text-zinc-500 uppercase">NBS</div>
              <div className="font-mono font-bold text-zinc-200 mt-0.5">{config.codigo_nbs}</div>
            </div>
          </div>

          <form onSubmit={handleSaveConfig} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-zinc-400">
                  Inscrição Municipal
                </span>
                <input
                  type="text"
                  value={imInput}
                  onChange={(e) => setImInput(e.target.value)}
                  placeholder="Ex.: 123456"
                  className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 focus:border-[#00E676] outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-zinc-400">
                  Taxa Intermediação (%)
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="50"
                  value={taxaInput}
                  onChange={(e) => setTaxaInput(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 focus:border-[#00E676] outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-zinc-400">
                  Alíquota Simples (%)
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="33"
                  value={aliquotaInput}
                  onChange={(e) => setAliquotaInput(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 focus:border-[#00E676] outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-zinc-400">
                  Série DPS (API)
                </span>
                <input
                  type="text"
                  value={serieInput}
                  onChange={(e) => setSerieInput(e.target.value)}
                  placeholder="900"
                  className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 focus:border-[#00E676] outline-none"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-zinc-400">
                Descrição padrão do serviço na NFS-e
              </span>
              <textarea
                rows={2}
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 focus:border-[#00E676] outline-none resize-none"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-zinc-500">
                Último nDPS emitido: <strong className="text-zinc-200">{config.ultimo_numero_dps}</strong>
              </span>
              <button
                type="submit"
                data-testid="nfse-save-config-btn"
                disabled={savingConfig}
                className="h-9 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d46c] disabled:opacity-60 text-[#09090B] text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer border-0"
              >
                {savingConfig ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                Salvar Parâmetros Fiscais
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* 4. Card Emissão Manual (Teste em Homologação / Avulsa Oficial em Produção) */}
      <section
        data-testid="nfse-test-emit-card"
        className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-extrabold text-zinc-100">
            {isProducao
              ? "Emissão Avulsa Oficial (Produção · sefin.nfse.gov.br)"
              : "Emissão de Teste Controlada (Produção Restrita · `producaorestrita.nfse.gov.br`)"}
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            {isProducao ? (
              <>
                Dispara 1 emissão oficial com <strong>validade fiscal real</strong> contra a SEFIN
                Nacional (exige confirmação explícita). O frete retido é meramente informativo e{" "}
                <strong>nunca</strong> entra na base da NFS-e.
              </>
            ) : (
              <>
                Dispara 1 emissão real contra o servidor de Homologação do governo. O frete retido é
                meramente informativo e <strong>nunca</strong> entra na base da NFS-e.
              </>
            )}
          </p>
        </div>

        <form onSubmit={handleEmitTest} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-zinc-400">Tipo Tomador</span>
              <select
                data-testid="nfse-test-tomador-tipo"
                value={tomadorTipo}
                onChange={(e) => setTomadorTipo(e.target.value as "cpf" | "cnpj")}
                className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 outline-none"
              >
                <option value="cpf">Pessoa Física (CPF)</option>
                <option value="cnpj">Pessoa Jurídica (CNPJ)</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-zinc-400">
                Documento ({tomadorTipo.toUpperCase()})
              </span>
              <input
                type="text"
                data-testid="nfse-test-tomador-doc"
                value={tomadorDoc}
                onChange={(e) => setTomadorDoc(e.target.value)}
                placeholder={tomadorTipo === "cpf" ? "000.000.000-00" : "00.000.000/0000-00"}
                className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-zinc-400">
                Nome / Razão Social
              </span>
              <input
                type="text"
                data-testid="nfse-test-tomador-nome"
                value={tomadorNome}
                onChange={(e) => setTomadorNome(e.target.value)}
                placeholder="Nome do tomador de teste"
                className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-zinc-400">Categoria</span>
              <select
                data-testid="nfse-test-categoria"
                value={categoriaTeste}
                onChange={(e) => setCategoriaTeste(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 outline-none"
              >
                {CATEGORIA_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-zinc-400">
                E-mail do Tomador (opcional)
              </span>
              <input
                type="email"
                value={tomadorEmail}
                onChange={(e) => setTomadorEmail(e.target.value)}
                placeholder="tomador@exemplo.com"
                className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-zinc-400">
                Valor Bruto (opcional · auditoria)
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={valorBrutoInput}
                onChange={(e) => handleValorBrutoChange(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-zinc-400">
                Frete Retido (opcional · fora da base)
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={valorFreteInput}
                onChange={(e) => setValorFreteInput(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-extrabold text-[#00E676]">
                Valor Taxa UBT / Base NFS-e (R$)
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                data-testid="nfse-test-valor-servico"
                value={basePreview.exempt ? "0.00" : valorTaxaUbtInput}
                disabled={basePreview.exempt}
                onChange={(e) => setValorTaxaUbtInput(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-[#00E676]/50 text-xs font-bold text-[#00E676] disabled:opacity-50 outline-none"
              />
            </label>
          </div>

          {basePreview.exempt && (
            <div
              data-testid="nfse-exempt-warning"
              className="rounded-xl bg-amber-500/10 border border-amber-500/40 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                <strong>Arte &amp; Cultura / Taxa 0% — Isento de NFS-e:</strong> nenhuma nota
                fiscal é emitida para categorias sem taxa de intermediação UBT.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-zinc-400">
              Base efetiva da DPS:{" "}
              <strong className="text-[#00E676]">
                {basePreview.exempt ? "ISENTO (R$ 0,00)" : formatBrl(basePreview.valorServicoNfse)}
              </strong>{" "}
              (frete retido de {formatBrl(basePreview.valorFreteRetido)} excluído da base).
            </div>

            <button
              type="submit"
              data-testid="nfse-emit-test-btn"
              disabled={emittingTest || basePreview.exempt || Boolean(envMismatchError)}
              className="h-10 px-5 rounded-xl bg-[#00E676] hover:bg-[#00d46c] disabled:opacity-40 disabled:cursor-not-allowed text-[#09090B] text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer border-0"
            >
              {emittingTest ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {isProducao
                ? "Emitir NFS-e Oficial (Produção)"
                : "Emitir NFS-e de Teste (Homologação)"}
            </button>
          </div>
        </form>
      </section>

      {/* 4.5 Pedidos Concluídos Pendentes de NFS-e (resiliência pending_tomador_cpf / error) */}
      {pendingOrders.length > 0 && (
        <section
          data-testid="nfse-pending-orders-card"
          className="rounded-2xl bg-[#121215] border border-amber-500/40 p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Pedidos Concluídos Pendentes de NFS-e ({pendingOrders.length})
            </h2>
            <span className="text-[11px] text-zinc-400">
              Reemissão segura após regularização do CPF do cliente ou recuperação da SEFIN
            </span>
          </div>
          <div className="space-y-2">
            {pendingOrders.map((ord) => (
              <div
                key={ord.id}
                className="rounded-xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-mono font-bold text-zinc-200">
                    {ord.categoria.toUpperCase()} #{ord.id.slice(0, 8).toUpperCase()}{" "}
                    <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[10px] text-amber-300">
                      {ord.nfse_dispatch_status}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Produtos: {formatBrl(ord.subtotal)} · Frete (isento): {formatBrl(ord.taxa_entrega)}
                    {ord.taxa_ubt_valor != null ? ` · Base NFS-e: ${formatBrl(ord.taxa_ubt_valor)}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid={`nfse-retry-order-${ord.id}`}
                  disabled={retryingOrderId === ord.id || Boolean(envMismatchError)}
                  onClick={() => handleRetryPendingOrderNfse(ord)}
                  className="h-8 px-3 rounded-lg bg-[#00E676] hover:bg-[#00d46c] disabled:opacity-40 text-[#09090B] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer border-0"
                >
                  {retryingOrderId === ord.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Emitir NFS-e Pendente
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Tabela Auditável de Notas Emitidas */}
      <section
        data-testid="nfse-emissoes-table"
        className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-extrabold text-zinc-100">
            Notas Emitidas — Auditoria ({filteredEmissoes.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-[#09090B] border border-zinc-800 rounded-xl p-1">
              {STATUS_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setStatusFilter(f.key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border-0 transition-colors ${
                    statusFilter === f.key
                      ? "bg-[#00E676] text-[#09090B]"
                      : "bg-transparent text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar doc, chave ou nDPS..."
                className="h-8 pl-8 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-zinc-100 outline-none focus:border-[#00E676]"
              />
            </div>
          </div>
        </div>

        {filteredEmissoes.length === 0 ? (
          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-8 text-center text-xs text-zinc-500">
            Nenhuma emissão encontrada para os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto no-scrollbar">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
                  <SortableTableHeader
                    label="Data / DPS"
                    sortKey="created_at"
                    activeKey={nfseSort.key}
                    direction={nfseSort.direction}
                    onSort={(k) => toggleNfseSort(k, "desc")}
                    className="py-2.5 pr-3"
                  />
                  <SortableTableHeader
                    label="Tomador"
                    sortKey="tomador"
                    activeKey={nfseSort.key}
                    direction={nfseSort.direction}
                    onSort={(k) => toggleNfseSort(k, "asc")}
                    className="py-2.5 pr-3"
                  />
                  <SortableTableHeader
                    label="Categoria"
                    sortKey="categoria"
                    activeKey={nfseSort.key}
                    direction={nfseSort.direction}
                    onSort={(k) => toggleNfseSort(k, "asc")}
                    className="py-2.5 pr-3"
                  />
                  <SortableTableHeader
                    label="Base NFS-e"
                    sortKey="valor"
                    activeKey={nfseSort.key}
                    direction={nfseSort.direction}
                    onSort={(k) => toggleNfseSort(k, "desc")}
                    className="py-2.5 pr-3"
                  />
                  <SortableTableHeader
                    label="Status / Chave"
                    sortKey="status"
                    activeKey={nfseSort.key}
                    direction={nfseSort.direction}
                    onSort={(k) => toggleNfseSort(k, "asc")}
                    className="py-2.5 pr-3"
                  />
                  <th className="py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {sortedEmissoes.map((row) => {
                  const badge = statusBadgeStyle(row.status);
                  const isBusy = busyRowId === row.id;
                  return (
                    <tr key={row.id} className="hover:bg-zinc-900/40">
                      <td className="py-3 pr-3 align-top">
                        <div className="font-semibold text-zinc-200">
                          {formatDateBr(row.created_at)}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          Série {row.serie_dps} · DPS #{row.numero_dps}
                        </div>
                      </td>
                      <td className="py-3 pr-3 align-top">
                        <div className="font-semibold text-zinc-200">{row.tomador_nome}</div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {formatCpfCnpj(row.tomador_documento)}
                        </div>
                      </td>
                      <td className="py-3 pr-3 align-top">
                        <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[11px] font-semibold text-zinc-300">
                          {row.categoria}
                        </span>
                      </td>
                      <td className="py-3 pr-3 align-top">
                        <div className="font-extrabold text-[#00E676]">
                          {formatBrl(row.valor_servico_nfse)}
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          Bruto: {formatBrl(row.valor_transacao_bruta)} · Frete:{" "}
                          {formatBrl(row.valor_frete_retido)}
                        </div>
                      </td>
                      <td className="py-3 pr-3 align-top space-y-1">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        {row.chave_acesso && (
                          <div className="font-mono text-[10px] text-zinc-400 break-all max-w-[220px]">
                            {row.chave_acesso}
                          </div>
                        )}
                        {row.erro_mensagem && (
                          <div
                            data-testid={`nfse-row-error-${row.id}`}
                            className="text-[10px] text-red-300 max-w-[340px] break-words leading-relaxed"
                          >
                            {row.erro_codigo ? `[${row.erro_codigo}] ` : ""}
                            {row.erro_mensagem}
                          </div>
                        )}
                        {row.cancelamento_motivo && (
                          <div className="text-[10px] text-zinc-400 max-w-[240px]">
                            Motivo: {row.cancelamento_motivo}
                          </div>
                        )}
                      </td>
                      <td className="py-3 text-right align-top">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleDownloadSignedDoc(
                                row.xml_nfse_path || row.xml_dps_path,
                                "XML",
                              )
                            }
                            disabled={!row.xml_nfse_path && !row.xml_dps_path}
                            className="px-2.5 py-1 rounded-lg bg-[#09090B] border border-zinc-700 hover:border-zinc-500 disabled:opacity-40 text-[11px] font-bold text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileCode2 className="w-3.5 h-3.5" /> XML
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleDownloadSignedDoc(row.danfse_pdf_path, "DANFSe PDF")
                            }
                            disabled={!row.danfse_pdf_path}
                            className="px-2.5 py-1 rounded-lg bg-[#09090B] border border-zinc-700 hover:border-[#00E676]/60 disabled:opacity-40 text-[11px] font-bold text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" /> DANFSe
                          </button>

                          {row.chave_acesso && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleReconsultar(row)}
                              className="px-2.5 py-1 rounded-lg bg-[#09090B] border border-zinc-700 hover:border-sky-500/60 disabled:opacity-40 text-[11px] font-bold text-sky-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? "animate-spin" : ""}`} />
                              Reconsultar
                            </button>
                          )}

                          {row.status === "authorized" && (
                            <button
                              type="button"
                              data-testid={`nfse-open-cancel-${row.id}`}
                              onClick={() => {
                                setCancelTarget(row);
                                setCancelMotivo("");
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-500/15 border border-red-500/40 hover:bg-red-500/25 text-[11px] font-bold text-red-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Cancelar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Dark Gamer/Bet: Confirmação Explícita de Emissão Oficial em Produção (zero window.confirm) */}
      {showProdEmitConfirm && (
        <div
          data-testid="nfse-prod-confirm-modal"
          className="fixed inset-0 z-[1600] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border-2 border-[#00E676]/50 p-5 space-y-4 shadow-2xl overflow-y-auto no-scrollbar">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-zinc-100 flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#00E676]" />
                  Confirmar Emissão Oficial (Produção)
                </h3>
                <p className="text-xs text-amber-300 mt-1 font-semibold">
                  Esta NFS-e será transmitida à SEFIN Nacional (tpAmb = 1) com validade fiscal real.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar confirmação"
                onClick={() => setShowProdEmitConfirm(false)}
                className="p-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">Tomador</span>
                <span className="font-bold text-zinc-100 text-right">{tomadorNome.trim()}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">{tomadorTipo.toUpperCase()}</span>
                <span className="font-mono font-semibold text-zinc-200">
                  {formatCpfCnpj(tomadorDoc)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">Categoria</span>
                <span className="font-semibold text-zinc-200">{categoriaTeste}</span>
              </div>
              <div className="flex justify-between gap-2 pt-1.5 border-t border-zinc-800">
                <span className="text-zinc-400 font-bold">Base NFS-e (Taxa UBT)</span>
                <span className="font-extrabold text-[#00E676] text-sm">
                  {formatBrl(basePreview.valorServicoNfse)}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowProdEmitConfirm(false)}
                className="h-9 px-4 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                data-testid="nfse-confirm-prod-emit-btn"
                disabled={emittingTest}
                onClick={executeEmit}
                className="h-9 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d46c] disabled:opacity-40 text-[#09090B] text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer border-0"
              >
                {emittingTest ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                Confirmar Emissão Oficial
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Dark Gamer/Bet: Cancelar NFS-e (e101101) — sem diálogo nativo */}
      {cancelTarget && (
        <div
          data-testid="nfse-cancel-modal"
          className="fixed inset-0 z-[1600] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-red-500/40 p-5 space-y-4 shadow-2xl overflow-y-auto no-scrollbar">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-zinc-100 flex items-center gap-2">
                  <XCircle className="w-5 h-5 text-red-400" />
                  Cancelar NFS-e (Evento e101101)
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  DPS #{cancelTarget.numero_dps} · {cancelTarget.tomador_nome} (
                  {formatBrl(cancelTarget.valor_servico_nfse)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="p-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-zinc-300">
                Justificativa obrigatória (mínimo 15 caracteres)
              </span>
              <textarea
                rows={3}
                data-testid="nfse-cancel-motivo-input"
                value={cancelMotivo}
                onChange={(e) => setCancelMotivo(e.target.value)}
                placeholder={
                  isProducao
                    ? "Ex.: Erro de preenchimento na emissão oficial — substituição solicitada."
                    : "Ex.: Erro de preenchimento em teste controlado na Produção Restrita."
                }
                className="w-full p-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-zinc-100 focus:border-red-400 outline-none resize-none"
              />
              <span className="text-[11px] text-zinc-500">
                {cancelMotivo.trim().length}/15 caracteres mínimos
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="h-9 px-4 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                data-testid="nfse-confirm-cancel-btn"
                disabled={cancelling || cancelMotivo.trim().length < 15}
                onClick={handleConfirmCancel}
                className="h-9 px-4 rounded-xl bg-red-500 hover:bg-red-600 disabled:opacity-40 text-white text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer border-0"
              >
                {cancelling ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                Confirmar Cancelamento
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
