import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bug,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Clock,
  ExternalLink,
  HelpCircle,
  Lightbulb,
  MessageCircle,
  MessageSquareWarning,
  MonitorSmartphone,
  RefreshCw,
  Search,
  Sparkles,
  User,
  Wifi,
  X,
} from "lucide-react";
import { Card, Pill } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { supabase } from "@/lib/supabase";
import { useAccessContext } from "@/hooks/useAccessContext";
import {
  buildErrorDiagnosisPrompt,
  formatEventTimeBR,
  normalizeFeedbackDiagnostics,
} from "@/lib/feedbackPromptBuilder";

export interface UserFeedbackRow {
  id: string;
  user_id: string | null;
  user_name: string | null;
  user_email: string | null;
  user_role_mode: "comprar" | "vender" | "admin" | "anon" | string;
  tipo: "erro" | "sugestao" | "duvida";
  status: "novo" | "em_analise" | "resolvido" | "descartado";
  mensagem: string;
  inferred_action: string;
  route_path: string;
  vertical: string | null;
  screenshot_path: string | null;
  technical_context: any;
  admin_notes: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  created_at: string;
  updated_at: string;
}

const TIPO_META: Record<
  UserFeedbackRow["tipo"],
  { label: string; bg: string; color: string; Icon: typeof Bug }
> = {
  erro: {
    label: "Informar erro",
    bg: "rgba(244,63,94,0.16)",
    color: "#FB7185",
    Icon: Bug,
  },
  sugestao: {
    label: "Sugestão",
    bg: "rgba(251,191,36,0.16)",
    color: "#FBBF24",
    Icon: Lightbulb,
  },
  duvida: {
    label: "Tenho uma dúvida",
    bg: "rgba(56,189,248,0.16)",
    color: "#38BDF8",
    Icon: HelpCircle,
  },
};

const STATUS_META: Record<
  UserFeedbackRow["status"],
  { label: string; bg: string; color: string }
> = {
  novo: { label: "Novo", bg: "rgba(0,230,118,0.16)", color: "#00E676" },
  em_analise: { label: "Em análise", bg: "rgba(251,191,36,0.16)", color: "#FBBF24" },
  resolvido: { label: "Resolvido", bg: "rgba(56,189,248,0.16)", color: "#38BDF8" },
  descartado: { label: "Descartado", bg: "rgba(161,161,170,0.16)", color: "#A1A1AA" },
};

const formatDateTimeBR = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export function normalizeBrazilWhatsAppPhone(raw?: string | null): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 10) return "";
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    return digits;
  }
  return `55${digits}`;
}

export function buildFeedbackWhatsAppReplyMessage(
  tipo: UserFeedbackRow["tipo"],
  userName?: string | null,
): string {
  const firstName = String(userName || "").trim().split(/\s+/)[0] || "cliente";
  if (tipo === "sugestao") {
    return `Olá, ${firstName}! Tudo bem? Aqui é da equipe UBT Serviços 🌴 Muito obrigado pela sugestão que você enviou pelo app! Adoramos ouvir quem usa a UBT no dia a dia.`;
  }
  if (tipo === "duvida") {
    return `Olá, ${firstName}! Tudo bem? Aqui é da equipe UBT Serviços 🌴 Recebemos a sua dúvida pelo app e estamos por aqui para te ajudar!`;
  }
  return `Olá, ${firstName}! Tudo bem? Aqui é da equipe UBT Serviços 🌴 Recebemos o problema que você informou pelo app e já estamos cuidando disso para resolver o mais rápido possível. Podemos confirmar um detalhe com você?`;
}

export function buildFeedbackWhatsAppUrl(
  phoneRaw: string | null | undefined,
  tipo: UserFeedbackRow["tipo"],
  userName?: string | null,
): string | null {
  const normalized = normalizeBrazilWhatsAppPhone(phoneRaw);
  if (!normalized) return null;
  const msg = buildFeedbackWhatsAppReplyMessage(tipo, userName);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(msg)}`;
}

export default function AdminFeedbacksPage() {
  const navigate = useNavigate();
  const toast = useAdminToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const { context: accessCtx } = useAccessContext();

  const [rows, setRows] = useState<UserFeedbackRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTipos, setSelectedTipos] = useState<UserFeedbackRow["tipo"][]>([]);
  const [filterStatus, setFilterStatus] = useState<"todos" | UserFeedbackRow["status"]>("todos");
  const [searchQuery, setSearchQuery] = useState("");

  // Modal de Detalhes e Triagem
  const [selected, setSelected] = useState<UserFeedbackRow | null>(null);
  const [selectedUserPhone, setSelectedUserPhone] = useState<string | null>(null);
  const [loadingUserPhone, setLoadingUserPhone] = useState(false);
  const [signedScreenshotUrl, setSignedScreenshotUrl] = useState<string | null>(null);
  const [loadingScreenshot, setLoadingScreenshot] = useState(false);
  const [triageStatus, setTriageStatus] = useState<UserFeedbackRow["status"]>("novo");
  const [triageNotes, setTriageNotes] = useState("");
  const [savingTriage, setSavingTriage] = useState(false);
  const [showFullUserAgent, setShowFullUserAgent] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [promptCopied, setPromptCopied] = useState(false);

  const fetchFeedbacks = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from("user_feedbacks")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);

      if (error) throw error;
      setRows(Array.isArray(data) ? (data as UserFeedbackRow[]) : []);
    } catch (err: any) {
      toastRef.current.show(`Erro ao carregar feedbacks: ${err?.message || "tente novamente"}`, "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchFeedbacks();
  }, [fetchFeedbacks]);

  const openDetails = async (row: UserFeedbackRow) => {
    setSelected(row);
    setTriageStatus(row.status);
    setTriageNotes(row.admin_notes || "");
    setSignedScreenshotUrl(null);
    setSelectedUserPhone(null);
    setShowFullUserAgent(false);
    setShowPromptPreview(false);
    setPromptCopied(false);

    // 1) Busca segura do telefone do remetente em public.usuarios.telefone (fallback profiles.phone)
    if (row.user_id || row.user_email) {
      setLoadingUserPhone(true);
      void (async () => {
        try {
          let foundPhone: string | null = null;
          if (row.user_id && typeof (supabase as any)?.from === "function") {
            const { data: uRow } = await (supabase as any)
              .from("usuarios")
              .select("telefone")
              .eq("id", row.user_id)
              .maybeSingle();
            if (uRow?.telefone) foundPhone = String(uRow.telefone);
          }
          if (!foundPhone && row.user_email && typeof (supabase as any)?.from === "function") {
            const { data: uByEmail } = await (supabase as any)
              .from("usuarios")
              .select("telefone")
              .eq("email", row.user_email)
              .maybeSingle();
            if (uByEmail?.telefone) foundPhone = String(uByEmail.telefone);
          }
          if (!foundPhone && row.user_id && typeof (supabase as any)?.from === "function") {
            const { data: pRow } = await (supabase as any)
              .from("profiles")
              .select("phone")
              .eq("id", row.user_id)
              .maybeSingle();
            if (pRow?.phone) foundPhone = String(pRow.phone);
          }
          setSelectedUserPhone(foundPhone);
        } catch {
          setSelectedUserPhone(null);
        } finally {
          setLoadingUserPhone(false);
        }
      })();
    } else {
      setLoadingUserPhone(false);
    }

    // 2) Link assinado do print automático
    if (!row.screenshot_path || !supabase?.storage?.from) return;
    setLoadingScreenshot(true);
    try {
      const { data, error } = await supabase.storage
        .from("feedback-screenshots")
        .createSignedUrl(row.screenshot_path, 3600);
      if (!error && data?.signedUrl) {
        setSignedScreenshotUrl(data.signedUrl);
      }
    } catch {
      setSignedScreenshotUrl(null);
    } finally {
      setLoadingScreenshot(false);
    }
  };

  const handleSaveTriage = async () => {
    if (!selected || savingTriage) return;
    setSavingTriage(true);
    try {
      const isResolved = triageStatus === "resolvido" || triageStatus === "descartado";
      const patch = {
        status: triageStatus,
        admin_notes: triageNotes.trim() || null,
        resolved_at: isResolved ? new Date().toISOString() : null,
        resolved_by: isResolved ? accessCtx?.user_id || null : null,
      };
      const { error } = await (supabase as any)
        .from("user_feedbacks")
        .update(patch)
        .eq("id", selected.id);
      if (error) throw error;

      setRows((prev) =>
        prev.map((item) =>
          item.id === selected.id ? { ...item, ...patch, updated_at: new Date().toISOString() } : item,
        ),
      );
      setSelected((prev) => (prev ? { ...prev, ...patch } : prev));
      toast.show("Triagem salva com sucesso!", "success");
    } catch (err: any) {
      toast.show(`Erro ao salvar triagem: ${err?.message || "tente novamente"}`, "error");
    } finally {
      setSavingTriage(false);
    }
  };

  const kpis = useMemo(() => {
    let erros = 0;
    let sugestoes = 0;
    let duvidas = 0;
    let novos = 0;
    for (const r of rows) {
      if (r.tipo === "erro") erros += 1;
      else if (r.tipo === "sugestao") sugestoes += 1;
      else if (r.tipo === "duvida") duvidas += 1;
      if (r.status === "novo") novos += 1;
    }
    return { total: rows.length, erros, sugestoes, duvidas, novos };
  }, [rows]);

  const toggleTipoFilter = (tipo: UserFeedbackRow["tipo"]) => {
    setSelectedTipos((prev) =>
      prev.includes(tipo) ? prev.filter((item) => item !== tipo) : [...prev, tipo],
    );
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (selectedTipos.length > 0 && selectedTipos.length < 3 && !selectedTipos.includes(r.tipo)) {
        return false;
      }
      if (filterStatus !== "todos" && r.status !== filterStatus) return false;
      if (!q) return true;
      const haystack = [
        r.user_name,
        r.user_email,
        r.route_path,
        r.vertical,
        r.inferred_action,
        r.mensagem,
        r.admin_notes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, selectedTipos, filterStatus, searchQuery]);

  const sortExtractors = useMemo(
    () => ({
      created_at: (r: UserFeedbackRow) => new Date(r.created_at || 0).getTime(),
      tipo: (r: UserFeedbackRow) => r.tipo,
      usuario: (r: UserFeedbackRow) => (r.user_name || r.user_email || "").toLowerCase(),
      rota: (r: UserFeedbackRow) => `${r.vertical || ""} ${r.route_path || ""}`.toLowerCase(),
      inferred_action: (r: UserFeedbackRow) => (r.inferred_action || "").toLowerCase(),
      status: (r: UserFeedbackRow) => r.status,
      print: (r: UserFeedbackRow) => (r.screenshot_path ? 1 : 0),
    }),
    [],
  );

  const { sortedRows, sortConfig, toggleSort } = useTableSort(filteredRows, sortExtractors, {
    key: "created_at",
    direction: "desc",
  });

  const selectedDiagnostics = useMemo(
    () => (selected ? normalizeFeedbackDiagnostics(selected) : null),
    [selected],
  );
  const selectedPromptText = useMemo(
    () => (selected ? buildErrorDiagnosisPrompt(selected) : ""),
    [selected],
  );
  const selectedWhatsAppReplyUrl = useMemo(
    () =>
      selected
        ? buildFeedbackWhatsAppUrl(selectedUserPhone, selected.tipo, selected.user_name)
        : null,
    [selected, selectedUserPhone],
  );

  const handleCopyDiagnosisPrompt = async () => {
    if (!selectedPromptText) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(selectedPromptText);
      } else {
        const ta = document.createElement("textarea");
        ta.value = selectedPromptText;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setPromptCopied(true);
      toast.show("Prompt de diagnóstico copiado! Cole no chat para gerar o fix.", "success");
      window.setTimeout(() => setPromptCopied(false), 2600);
    } catch {
      toast.show("Não foi possível copiar automaticamente. Abra a prévia e copie manualmente.", "error");
    }
  };

  return (
    <div style={{ maxWidth: 1280, margin: "0 auto", padding: "24px 20px 64px" }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 14,
          marginBottom: 20,
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                background: "rgba(0,230,118,0.14)",
                border: "1px solid rgba(0,230,118,0.35)",
                color: "#00E676",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <MessageSquareWarning size={19} />
            </div>
            <div>
              <h1 style={{ fontFamily: "Syne", fontSize: 22, fontWeight: 800, margin: 0, color: "var(--admin-text)" }}>
                Feedback usuários
              </h1>
              <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)", margin: "2px 0 0" }}>
                Erros, sugestões e dúvidas enviados pelo App com print automático e inferência da ação.
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchFeedbacks()}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "10px 14px",
            borderRadius: 10,
            background: "var(--admin-surface)",
            border: "1px solid var(--admin-border)",
            color: "var(--admin-text)",
            fontFamily: "DM Sans",
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Atualizar
        </button>
      </div>

      {/* KPIs */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
          gap: 12,
          marginBottom: 20,
        }}
      >
        {[
          { label: "Total", value: kpis.total, color: "#F4F4F5", testId: "kpi-feedback-total" },
          { label: "Erros", value: kpis.erros, color: "#FB7185", testId: "kpi-feedback-erros" },
          { label: "Sugestões", value: kpis.sugestoes, color: "#FBBF24", testId: "kpi-feedback-sugestoes" },
          { label: "Dúvidas", value: kpis.duvidas, color: "#38BDF8", testId: "kpi-feedback-duvidas" },
          { label: "Novos (não tratados)", value: kpis.novos, color: "#00E676", testId: "kpi-feedback-novos" },
        ].map((k) => (
          <Card key={k.label} style={{ padding: 16 }}>
            <div style={{ fontFamily: "DM Sans", fontSize: 11, color: "var(--admin-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
              {k.label}
            </div>
            <div
              data-testid={k.testId}
              style={{ fontFamily: "Syne", fontSize: 26, fontWeight: 800, color: k.color, marginTop: 6 }}
            >
              {k.value}
            </div>
          </Card>
        ))}
      </div>

      {/* Filtros */}
      <Card style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "erro", label: "Informar erro", activeColor: "#FB7185", activeBg: "rgba(244,63,94,0.18)" },
                { id: "sugestao", label: "Sugestão", activeColor: "#FBBF24", activeBg: "rgba(251,191,36,0.18)" },
                { id: "duvida", label: "Tenho uma dúvida", activeColor: "#38BDF8", activeBg: "rgba(56,189,248,0.18)" },
              ] as const
            ).map((btn) => {
              const isOn = selectedTipos.includes(btn.id);
              return (
                <button
                  key={btn.id}
                  type="button"
                  aria-pressed={isOn}
                  data-testid={`filter-tipo-${btn.id}`}
                  onClick={() => toggleTipoFilter(btn.id)}
                  className="inline-flex items-center gap-1.5 transition-all"
                  style={{
                    padding: "7px 12px",
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    border: isOn ? `1px solid ${btn.activeColor}` : "1px solid var(--admin-border)",
                    background: isOn ? btn.activeBg : "var(--admin-bg)",
                    color: isOn ? btn.activeColor : "var(--admin-subtle)",
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      background: isOn ? btn.activeColor : "rgba(161,161,170,0.35)",
                    }}
                  />
                  <span>{btn.label}</span>
                </button>
              );
            })}

            {selectedTipos.length > 0 && (
              <button
                type="button"
                data-testid="filter-tipo-clear"
                onClick={() => setSelectedTipos([])}
                className="text-[11px] font-semibold text-zinc-400 hover:text-white bg-transparent border-0 px-2 py-1 cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <select
              aria-label="Filtrar por status"
              data-testid="filter-status-select"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as any)}
              style={{
                padding: "8px 12px",
                borderRadius: 10,
                border: "1px solid var(--admin-border)",
                background: "var(--admin-bg)",
                color: "var(--admin-text)",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              <option value="todos">Todos os status</option>
              <option value="novo">Novo</option>
              <option value="em_analise">Em análise</option>
              <option value="resolvido">Resolvido</option>
              <option value="descartado">Descartado</option>
            </select>

            <div style={{ position: "relative", minWidth: 220 }}>
              <Search size={14} color="var(--admin-muted)" style={{ position: "absolute", left: 10, top: 10 }} />
              <input
                type="text"
                data-testid="feedback-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar usuário, rota, inferência..."
                style={{
                  width: "100%",
                  padding: "8px 12px 8px 32px",
                  borderRadius: 10,
                  border: "1px solid var(--admin-border)",
                  background: "var(--admin-bg)",
                  color: "var(--admin-text)",
                  fontSize: 12,
                }}
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Tabela com OrderBy e .no-scrollbar */}
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <div className="overflow-x-auto no-scrollbar">
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 880 }}>
            <thead>
              <tr style={{ background: "var(--admin-bg)", borderBottom: "1px solid var(--admin-border)" }}>
                <SortableTableHeader
                  label="Data/Hora"
                  sortKey="created_at"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
                <SortableTableHeader
                  label="Tipo"
                  sortKey="tipo"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
                <SortableTableHeader
                  label="Usuário"
                  sortKey="usuario"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
                <SortableTableHeader
                  label="Vertical / Rota"
                  sortKey="rota"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
                <SortableTableHeader
                  label="Ação Inferida"
                  sortKey="inferred_action"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
                <SortableTableHeader
                  label="Status"
                  sortKey="status"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
                <SortableTableHeader
                  label="Print"
                  sortKey="print"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  align="center"
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ padding: 32, textAlign: "center", color: "var(--admin-muted)", fontSize: 13 }}>
                    Carregando feedbacks dos usuários...
                  </td>
                </tr>
              ) : sortedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    data-testid="admin-feedbacks-empty"
                    style={{ padding: 36, textAlign: "center", color: "var(--admin-muted)", fontSize: 13 }}
                  >
                    Nenhum feedback encontrado para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                sortedRows.map((row) => {
                  const tipoInfo = TIPO_META[row.tipo] || TIPO_META.erro;
                  const statusInfo = STATUS_META[row.status] || STATUS_META.novo;
                  return (
                    <tr
                      key={row.id}
                      data-testid={`feedback-row-${row.id}`}
                      onClick={() => void openDetails(row)}
                      style={{
                        borderBottom: "1px solid var(--admin-border)",
                        cursor: "pointer",
                      }}
                      className="hover:bg-white/[0.03] transition-colors"
                    >
                      <td style={{ padding: "12px 14px", fontSize: 12, color: "var(--admin-subtle)", whiteSpace: "nowrap" }}>
                        {formatDateTimeBR(row.created_at)}
                      </td>
                      <td style={{ padding: "12px 14px", whiteSpace: "nowrap" }}>
                        <Pill bg={tipoInfo.bg} color={tipoInfo.color} size="sm">
                          {tipoInfo.label}
                        </Pill>
                      </td>
                      <td style={{ padding: "12px 14px", fontSize: 12, color: "var(--admin-text)" }}>
                        <div style={{ fontWeight: 700 }}>{row.user_name || "Usuário UBT"}</div>
                        <div style={{ fontSize: 11, color: "var(--admin-muted)" }}>{row.user_email || "—"}</div>
                      </td>
                      <td style={{ padding: "12px 14px", fontSize: 12, color: "var(--admin-subtle)" }}>
                        <div style={{ fontWeight: 600, color: "var(--admin-text)", textTransform: "capitalize" }}>
                          {row.vertical || "geral"}
                        </div>
                        <div style={{ fontFamily: "monospace", fontSize: 11, color: "var(--admin-muted)" }}>
                          {row.route_path}
                        </div>
                      </td>
                      <td style={{ padding: "12px 14px", fontSize: 12, color: "var(--admin-text)", maxWidth: 320 }}>
                        <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}>
                          {row.inferred_action}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--admin-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: 2 }}>
                          “{row.mensagem}”
                        </div>
                      </td>
                      <td style={{ padding: "12px 14px", whiteSpace: "nowrap" }}>
                        <Pill bg={statusInfo.bg} color={statusInfo.color} size="sm">
                          {statusInfo.label}
                        </Pill>
                      </td>
                      <td style={{ padding: "12px 14px", textAlign: "center" }}>
                        {row.screenshot_path ? (
                          <span title="Print anexado" className="inline-flex items-center justify-center text-[#00E676]">
                            <Camera size={15} />
                          </span>
                        ) : (
                          <span style={{ color: "var(--admin-muted)", fontSize: 11 }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal de Detalhes Completo (max-h-[90dvh] flex flex-col overflow-hidden) */}
      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-feedback-detail-modal"
          onClick={() => !savingTriage && setSelected(null)}
          className="fixed inset-0 z-[10500] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-zinc-800 shadow-[0_24px_60px_rgba(0,0,0,0.8)] text-white"
          >
            {/* Header fixo */}
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <Pill
                  bg={(TIPO_META[selected.tipo] || TIPO_META.erro).bg}
                  color={(TIPO_META[selected.tipo] || TIPO_META.erro).color}
                  size="sm"
                >
                  {(TIPO_META[selected.tipo] || TIPO_META.erro).label}
                </Pill>
                <Pill
                  bg={(STATUS_META[selected.status] || STATUS_META.novo).bg}
                  color={(STATUS_META[selected.status] || STATUS_META.novo).color}
                  size="sm"
                >
                  {(STATUS_META[selected.status] || STATUS_META.novo).label}
                </Pill>
                <span className="text-xs text-zinc-400 font-mono">
                  {formatDateTimeBR(selected.created_at)}
                </span>
              </div>
              <button
                type="button"
                disabled={savingTriage}
                onClick={() => setSelected(null)}
                aria-label="Fechar detalhes do feedback"
                className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Corpo rolável */}
            <div className="px-5 py-4 overflow-y-auto no-scrollbar flex flex-col gap-4">
              {/* Bloco: Inferência da Ação */}
              <div
                data-testid="feedback-detail-inferred-action"
                className="rounded-xl bg-[#00E676]/10 border border-[#00E676]/35 p-4"
              >
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#00E676]">
                  <Sparkles size={13} />
                  <span>Inferência da Ação</span>
                </div>
                <p className="text-sm font-bold text-white mt-1.5 mb-0 leading-snug">
                  {selected.inferred_action}
                </p>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-zinc-300 font-mono">
                  <span>Rota: {selected.route_path}</span>
                  <span>·</span>
                  <span>Vertical: {selected.vertical || "geral"}</span>
                  <span>·</span>
                  <span>Modo: {selected.user_role_mode || "comprar"}</span>
                </div>
              </div>

              {/* Depoimento + Remetente */}
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4">
                <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                  <div className="flex items-center gap-2 text-xs text-zinc-300">
                    <User size={14} className="text-[#00E676]" />
                    <strong>{selected.user_name || "Usuário UBT"}</strong>
                    <span className="text-zinc-500">({selected.user_email || "sem e-mail"})</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      data-testid="feedback-reply-whatsapp-btn"
                      data-whatsapp-url={selectedWhatsAppReplyUrl || ""}
                      disabled={!selectedWhatsAppReplyUrl || loadingUserPhone}
                      title={
                        loadingUserPhone
                          ? "Buscando WhatsApp cadastrado..."
                          : selectedWhatsAppReplyUrl
                            ? "Responder ao usuário no WhatsApp"
                            : "Sem WhatsApp cadastrado"
                      }
                      onClick={() => {
                        if (!selectedWhatsAppReplyUrl) return;
                        window.open(selectedWhatsAppReplyUrl, "_blank", "noopener,noreferrer");
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                        selectedWhatsAppReplyUrl && !loadingUserPhone
                          ? "bg-[#25D366]/15 hover:bg-[#25D366]/25 border-[#25D366]/45 text-[#25D366] cursor-pointer"
                          : "bg-zinc-900 border-zinc-800 text-zinc-500 cursor-not-allowed opacity-70"
                      }`}
                    >
                      <MessageCircle size={13} />
                      <span>
                        {loadingUserPhone
                          ? "Buscando WhatsApp..."
                          : selectedWhatsAppReplyUrl
                            ? "Responder via WhatsApp"
                            : "Sem WhatsApp cadastrado"}
                      </span>
                    </button>

                    {selected.user_id && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelected(null);
                          navigate(`/admin/clientes/${selected.user_id}`);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[#00E676] bg-transparent border-0 cursor-pointer"
                      >
                        <span>Ver perfil do cliente</span>
                        <ExternalLink size={12} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 mb-1">
                  Depoimento do Usuário
                </div>
                <p
                  data-testid="feedback-detail-message"
                  className="text-sm text-zinc-100 m-0 whitespace-pre-wrap leading-relaxed"
                >
                  {selected.mensagem}
                </p>
              </div>

              {/* Print automático da tela */}
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 inline-flex items-center gap-1.5">
                    <Camera size={13} className="text-[#00E676]" /> Print Automático da Tela
                  </span>
                  {signedScreenshotUrl && (
                    <a
                      href={signedScreenshotUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#00E676] no-underline"
                    >
                      <span>Abrir em tamanho real</span>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>

                {loadingScreenshot ? (
                  <p className="text-xs text-zinc-400 m-0">Gerando link seguro do print...</p>
                ) : signedScreenshotUrl ? (
                  <img
                    data-testid="feedback-detail-screenshot-img"
                    src={signedScreenshotUrl}
                    alt="Print automático enviado pelo usuário"
                    className="w-full max-h-80 object-contain rounded-lg border border-zinc-800 bg-black block"
                  />
                ) : (
                  <p className="text-xs text-zinc-500 m-0">
                    {selected.technical_context?.screenshot_note || "Nenhum print anexado a este relato."}
                  </p>
                )}
              </div>

              {/* Diagnóstico Técnico Completo (v1.48.1 — zero truncamento) */}
              {selectedDiagnostics && (
                <div
                  data-testid="feedback-detail-diagnostics"
                  className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 inline-flex items-center gap-1.5">
                      <MonitorSmartphone size={14} className="text-[#00E676]" />
                      <span>Diagnóstico Técnico Completo</span>
                    </div>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-300">
                      {selectedDiagnostics.environment} · App {selectedDiagnostics.appVersion} · SW{" "}
                      {selectedDiagnostics.swVersion}
                    </span>
                  </div>

                  {/* Grade estruturada sem truncamento */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {/* Sistema & Aparelho */}
                    <div className="rounded-lg bg-[#121215] border border-zinc-800/90 p-3 space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#00E676]">
                        Sistema & Aparelho
                      </div>
                      <div className="text-zinc-200 break-words">
                        <span className="text-zinc-500">SO: </span>
                        <strong data-testid="diag-os">{selectedDiagnostics.osLabel}</strong>
                      </div>
                      <div className="text-zinc-200 break-words">
                        <span className="text-zinc-500">Aparelho: </span>
                        <span data-testid="diag-device">
                          {selectedDiagnostics.deviceModel} ({selectedDiagnostics.deviceType})
                        </span>
                      </div>
                      <div className="text-zinc-200 break-words">
                        <span className="text-zinc-500">Navegador: </span>
                        <span data-testid="diag-browser">{selectedDiagnostics.browserLabel}</span>
                      </div>
                      <div className="text-zinc-200 break-words">
                        <span className="text-zinc-500">Execução: </span>
                        <span data-testid="diag-run-mode">{selectedDiagnostics.runModeLabel}</span>
                      </div>
                    </div>

                    {/* Tela & Rede */}
                    <div className="rounded-lg bg-[#121215] border border-zinc-800/90 p-3 space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400 inline-flex items-center gap-1">
                        <Wifi size={11} />
                        <span>Tela & Rede</span>
                      </div>
                      <div className="text-zinc-200 break-words font-mono text-[11px]">
                        <span className="text-zinc-500 font-sans">Viewport / Tela: </span>
                        {selectedDiagnostics.viewport} · {selectedDiagnostics.screenResolution} (DPR{" "}
                        {selectedDiagnostics.pixelRatio})
                      </div>
                      <div className="text-zinc-200 break-words">
                        <span className="text-zinc-500">Orientação: </span>
                        {selectedDiagnostics.orientation}
                      </div>
                      <div className="text-zinc-200 break-words">
                        <span className="text-zinc-500">Rede: </span>
                        {selectedDiagnostics.networkLabel}
                      </div>
                      <div className="text-zinc-200 break-words">
                        <span className="text-zinc-500">GPS / Locale: </span>
                        {selectedDiagnostics.gpsPermission} · {selectedDiagnostics.localeLabel}
                      </div>
                    </div>

                    {/* Rota & Sessão */}
                    <div className="sm:col-span-2 rounded-lg bg-[#121215] border border-zinc-800/90 p-3 space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                        Rota & Sessão
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                        <div className="break-all">
                          <span className="text-zinc-500">Rota atual: </span>
                          <span
                            data-testid="diag-current-route"
                            className={`font-mono font-bold ${
                              selectedDiagnostics.is404Page ? "text-rose-400" : "text-zinc-100"
                            }`}
                          >
                            {selectedDiagnostics.currentRoute}
                            {selectedDiagnostics.is404Page ? " [404]" : ""}
                          </span>
                        </div>
                        <div className="break-all">
                          <span className="text-zinc-500">Rota anterior: </span>
                          <span className="font-mono text-zinc-200">
                            {selectedDiagnostics.previousRoute}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-300">
                        <span>
                          <span className="text-zinc-500">Conta: </span>
                          {selectedDiagnostics.accountTypeLabel}
                        </span>
                        <span>
                          <span className="text-zinc-500">Role: </span>
                          <span className="font-mono">{selectedDiagnostics.userRole}</span>
                        </span>
                        <span>
                          <span className="text-zinc-500">Modo: </span>
                          <span className="font-mono">{selectedDiagnostics.roleMode}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Erros Capturados (JS / HTTP / 404) */}
                  {selectedDiagnostics.errors.length > 0 && (
                    <div data-testid="diag-errors-section">
                      <div className="text-[10px] font-bold uppercase text-rose-400 mb-1.5">
                        Erros Capturados · JS / HTTP / 404 ({selectedDiagnostics.errors.length})
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {selectedDiagnostics.errors.map((e, i) => {
                          const is404 =
                            e.status === 404 || String(e.detail || "").includes("[404]");
                          const tag = is404
                            ? "[404]"
                            : e.status
                              ? `[HTTP ${e.status}]`
                              : "[JS]";
                          return (
                            <div
                              key={i}
                              className="text-[11px] font-mono bg-rose-500/10 border border-rose-500/30 rounded-lg px-2.5 py-1.5 text-rose-200 break-words"
                            >
                              <span className="text-rose-400 mr-1.5">{formatEventTimeBR(e.at)}</span>
                              <span className="font-bold text-rose-300 mr-1.5">{tag}</span>
                              <span>{e.detail || e.label || "erro"}</span>
                              <span className="text-rose-300/80"> · {e.route}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Timeline Completa (todos os eventos, sem cortar o final) */}
                  {selectedDiagnostics.timeline.length > 0 && (
                    <div data-testid="diag-timeline-section">
                      <div className="text-[10px] font-bold uppercase text-zinc-400 mb-1.5">
                        Timeline Completa de Eventos ({selectedDiagnostics.timeline.length})
                      </div>
                      <div className="max-h-56 overflow-y-auto no-scrollbar flex flex-col gap-1 pr-1">
                        {selectedDiagnostics.timeline.map((ev, idx) => {
                          const is404 =
                            ev.status === 404 || String(ev.detail || "").includes("[404]");
                          const isErr = ev.kind === "error" || ev.kind === "network_error" || is404;
                          const badgeText = is404
                            ? "[404]"
                            : ev.kind === "network_error"
                              ? `[http ${ev.status || "err"}]`
                              : ev.kind === "error"
                                ? "[err]"
                                : `[${ev.kind}]`;
                          return (
                            <div
                              key={idx}
                              className={`text-[11px] font-mono rounded-md px-2 py-1 flex items-start gap-2 break-words ${
                                isErr
                                  ? "bg-rose-500/10 border border-rose-500/25 text-rose-200"
                                  : "text-zinc-300 bg-white/[0.02]"
                              }`}
                            >
                              <Clock size={11} className="shrink-0 text-zinc-500 mt-0.5" />
                              <span className="text-zinc-500 shrink-0">
                                {formatEventTimeBR(ev.at)}
                              </span>
                              <span
                                className={`font-bold shrink-0 ${
                                  isErr ? "text-rose-400" : "text-emerald-400"
                                }`}
                              >
                                {badgeText}
                              </span>
                              <span className="break-words min-w-0">
                                {ev.label || ev.detail || ev.route}
                                {ev.detail && ev.label && ev.detail !== ev.label
                                  ? ` (${ev.detail})`
                                  : ""}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* User-Agent completo expansível */}
                  <div className="pt-1 border-t border-zinc-800/80">
                    <button
                      type="button"
                      onClick={() => setShowFullUserAgent((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400 hover:text-zinc-200 bg-transparent border-0 cursor-pointer p-0"
                    >
                      {showFullUserAgent ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      <span>
                        {showFullUserAgent ? "Ocultar User-Agent completo" : "Ver User-Agent completo"}
                      </span>
                    </button>
                    {showFullUserAgent && (
                      <div className="mt-2 p-2.5 rounded-lg bg-[#121215] border border-zinc-800 font-mono text-[10px] text-zinc-400 break-all leading-relaxed">
                        {selectedDiagnostics.userAgentFull}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Prompt de Diagnóstico do Erro (Pronto para Copiar) */}
              <div
                data-testid="feedback-prompt-generator-card"
                className="rounded-xl bg-gradient-to-br from-emerald-500/10 via-[#09090B] to-amber-500/5 border border-emerald-500/35 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#00E676]">
                      Prompt de Diagnóstico do Erro (Pronto para Copiar)
                    </div>
                    <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                      Gera o dossiê completo em Markdown para colar no chat e obter o fix cirúrgico.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="copy-error-prompt-btn"
                    onClick={() => void handleCopyDiagnosisPrompt()}
                    className="h-9 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-display text-xs font-extrabold inline-flex items-center gap-1.5 border-0 cursor-pointer transition-colors shrink-0"
                  >
                    {promptCopied ? <Check size={14} /> : <ClipboardCopy size={14} />}
                    <span>{promptCopied ? "✓ Prompt copiado!" : "Copiar Prompt do Erro"}</span>
                  </button>
                </div>

                <div>
                  <button
                    type="button"
                    data-testid="toggle-prompt-preview-btn"
                    onClick={() => setShowPromptPreview((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300 hover:text-white bg-transparent border-0 cursor-pointer p-0"
                  >
                    {showPromptPreview ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    <span>{showPromptPreview ? "Ocultar prévia do prompt" : "Ver prévia do prompt gerado"}</span>
                  </button>
                  {showPromptPreview && (
                    <pre
                      data-testid="feedback-prompt-preview"
                      className="mt-2 p-3 rounded-lg bg-[#09090B] border border-zinc-800 text-[11px] font-mono text-zinc-300 whitespace-pre-wrap break-words max-h-56 overflow-y-auto no-scrollbar m-0 leading-relaxed"
                    >
                      {selectedPromptText}
                    </pre>
                  )}
                </div>
              </div>

              {/* Triagem da Equipe */}
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                  Triagem da Equipe
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-zinc-400 block mb-1">Status</label>
                    <select
                      data-testid="feedback-triage-status-select"
                      value={triageStatus}
                      onChange={(e) => setTriageStatus(e.target.value as UserFeedbackRow["status"])}
                      className="w-full rounded-lg bg-[#121215] border border-zinc-700 text-xs text-white px-3 py-2"
                    >
                      <option value="novo">Novo</option>
                      <option value="em_analise">Em análise</option>
                      <option value="resolvido">Resolvido</option>
                      <option value="descartado">Descartado</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-zinc-400 block mb-1">Notas internas</label>
                    <textarea
                      data-testid="feedback-triage-notes-input"
                      rows={2}
                      value={triageNotes}
                      onChange={(e) => setTriageNotes(e.target.value)}
                      placeholder="Anotações da triagem ou número da correção..."
                      className="w-full rounded-lg bg-[#121215] border border-zinc-700 text-xs text-white p-2 outline-none resize-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Footer fixo */}
            <div className="px-5 py-3.5 border-t border-zinc-800 bg-[#0E0E11] flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                disabled={savingTriage}
                onClick={() => setSelected(null)}
                className="px-4 h-10 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-300 text-xs font-bold cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="button"
                data-testid="feedback-triage-save-btn"
                disabled={savingTriage}
                onClick={() => void handleSaveTriage()}
                className="px-5 h-10 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-display text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 size={14} />
                <span>{savingTriage ? "Salvando..." : "Salvar Triagem"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
