import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Download,
  FileText,
  Loader2,
  LogOut,
  MessageCircle,
  Pizza,
  Power,
  Printer,
  Receipt,
  Save,
  Settings,
  Store,
  Truck,
  Users,
  Wine,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import { clearAccessContextCache, useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { formatSplitPercentPtBr, roundCurrency2 } from "@/lib/splitPriceCalculator";
import {
  getActiveEstablishmentMembership,
  getEstablishmentRoleLabel,
  type AccessContextData,
} from "@/lib/accessControl";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";
import { formatOrderStatusPtBr } from "@/lib/orderStatusPtBr";
import {
  buildOrderReceiptWhatsAppUrl,
  downloadOrderReceiptTextFile,
  formatPaymentMethodLabel,
  type ExtratoNfseInfo,
  type ExtratoOrderItem,
  type ExtratoReceiptOrder,
} from "@/lib/establishmentReceipt";
import { PIZZA_TAMANHOS, type PizzaTamanhoKey } from "@/lib/pizzasCatalog";
import { formatCategoryLabel, type EstablishmentRow } from "@/pages/admin/AdminEstabelecimentosPage";

type GerenciarTabKey = "operacao" | "equipe" | "extrato";

const DEFAULT_PIZZA_SIZES: PizzaTamanhoKey[] = ["broto", "grande"];

interface ProviderOpsSummary {
  aceita_entrega: boolean;
  aceita_retirada: boolean;
  taxa_entrega: number;
  permite_meio_a_meio?: boolean;
  tamanhos_ativos?: PizzaTamanhoKey[];
  tempo_medio_preparo_min?: number;
}

interface TeamMemberSummary {
  id: string;
  user_id?: string | null;
  role: string;
  ativo?: boolean;
  nome?: string | null;
  email?: string | null;
  telefone?: string | null;
}

interface PaidOrderEntry extends ExtratoReceiptOrder {
  tomador_id?: string | null;
  taxa_ubt_pct_aplicada?: number | null;
  taxa_ubt_valor?: number | null;
}

function formatExtratoOrderItemName(it: any): string {
  if (it?.nome_snapshot || it?.nome) {
    return String(it.nome_snapshot || it.nome);
  }
  const tamanhoLabel =
    it?.tamanho === "broto"
      ? "Broto"
      : it?.tamanho === "media"
        ? "Média"
        : it?.tamanho === "grande"
          ? "Grande"
          : it?.tamanho === "familia"
            ? "Família"
            : "";
  const baseName =
    it?.is_meio_a_meio && it?.sabor_2_nome
      ? `½ ${it.sabor_1_nome || "Sabor"} / ½ ${it.sabor_2_nome}`
      : String(it?.sabor_1_nome || it?.borda_nome || "Item");
  const withSize =
    tamanhoLabel && (!it?.tipo_item || it.tipo_item === "pizza" || it.tipo_item === "sabor")
      ? `${baseName} (${tamanhoLabel})`
      : baseName;
  const withBorda =
    it?.borda_nome &&
    it?.sabor_1_nome &&
    !/^sem\s+borda/i.test(String(it.borda_nome).trim())
      ? `${withSize} + Borda ${it.borda_nome}`
      : withSize;
  return withBorda;
}

export interface EstabelecimentoGerenciarPageProps {
  accessContextOverride?: AccessContextData | null;
}

export default function EstabelecimentoGerenciarPage({
  accessContextOverride,
}: EstabelecimentoGerenciarPageProps = {}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const split = useActivePlatformSplit();
  const accessHook = useAccessContext();
  const accessCtx =
    accessContextOverride !== undefined ? accessContextOverride : accessHook.context;

  const effectiveEmail = accessCtx?.email || user?.email || null;
  const isSuperAdmin =
    accessCtx?.global_role === "super_admin" ||
    accessCtx?.global_role === "admin" ||
    isPreLaunchAllowedEmail(effectiveEmail);
  const myMembership = useMemo(
    () => getActiveEstablishmentMembership(accessCtx, id),
    [accessCtx, id],
  );
  const myRole = myMembership?.role ?? null;
  const effectiveRole = isSuperAdmin ? "gestao" : myRole || "prestador";

  const canViewFinancial = effectiveRole === "gestao" || effectiveRole === "gerencia";
  const isPrestadorOnly = effectiveRole === "prestador";
  const canManageOps = effectiveRole === "gestao" || effectiveRole === "gerencia";
  const canEditModalitiesOnly = effectiveRole === "colaborador";

  const [activeTab, setActiveTab] = useState<GerenciarTabKey>("operacao");
  const [establishment, setEstablishment] = useState<EstablishmentRow | null>(null);
  const [opsSummary, setOpsSummary] = useState<ProviderOpsSummary | null>(null);
  const [team, setTeam] = useState<TeamMemberSummary[]>([]);
  const [paidEntries, setPaidEntries] = useState<PaidOrderEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingOps, setSavingOps] = useState(false);
  const [receiptModalOrder, setReceiptModalOrder] = useState<PaidOrderEntry | null>(null);
  const [busyNfseOrderId, setBusyNfseOrderId] = useState<string | null>(null);
  const [busyWhatsAppOrderId, setBusyWhatsAppOrderId] = useState<string | null>(null);

  // Estados editáveis de Operação (gestao e gerencia)
  const [fazEntrega, setFazEntrega] = useState(true);
  const [fazRetirada, setFazRetirada] = useState(true);
  const [taxaEntrega, setTaxaEntrega] = useState("0,00");
  const [aceitaMeioAMeio, setAceitaMeioAMeio] = useState(true);
  const [tamanhosAtivos, setTamanhosAtivos] = useState<PizzaTamanhoKey[]>(DEFAULT_PIZZA_SIZES);
  const [tempoPreparoMin, setTempoPreparoMin] = useState("40");

  const handleLogout = async () => {
    clearAccessContextCache();
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    navigate("/login", { replace: true });
  };

  const hydrateOpsForm = useCallback((ops: ProviderOpsSummary | null) => {
    setFazEntrega(ops?.aceita_entrega !== false);
    setFazRetirada(ops?.aceita_retirada !== false);
    setTaxaEntrega(Number(ops?.taxa_entrega || 0).toFixed(2).replace(".", ","));
    setAceitaMeioAMeio(ops?.permite_meio_a_meio !== false);
    const validSizes =
      Array.isArray(ops?.tamanhos_ativos) && ops.tamanhos_ativos.length > 0
        ? (ops.tamanhos_ativos as PizzaTamanhoKey[]).filter((s) =>
            (["broto", "media", "grande", "familia"] as PizzaTamanhoKey[]).includes(s),
          )
        : DEFAULT_PIZZA_SIZES;
    setTamanhosAtivos(validSizes.length > 0 ? validSizes : DEFAULT_PIZZA_SIZES);
    setTempoPreparoMin(String(Number(ops?.tempo_medio_preparo_min || 40)));
  }, []);

  const loadData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const { data: estData, error: estErr } = await (supabase as any)
        .from("estabelecimentos")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (estErr) throw estErr;

      const est = (estData as EstablishmentRow | null) || null;
      setEstablishment(est);

      const normCat = String(est?.categoria_principal || "").toLowerCase();
      let targetUid = est?.owner_user_id || user?.uid || null;

      if (
        est?.id &&
        ["pizzas", "pizza", "pizzaria", "adegas", "adega"].includes(normCat)
      ) {
        try {
          const { data: prov } = await (supabase as any).rpc(
            "ensure_establishment_operational_profile",
            { p_estabelecimento_id: est.id },
          );
          if (prov && typeof prov === "object" && prov.provider_user_id) {
            targetUid = String(prov.provider_user_id);
          }
        } catch {
          // fallback silencioso em ambientes/testes
        }
      }

      const ordersTable =
        normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria"
          ? "pizza_pedidos"
          : normCat === "adegas" || normCat === "adega"
            ? "adega_pedidos"
            : null;

      const loadPaidOrders = async (): Promise<{ data: PaidOrderEntry[] }> => {
        if (!targetUid || !ordersTable || !canViewFinancial) return { data: [] };
        try {
          const selectCols =
            ordersTable === "adega_pedidos"
              ? "id, tomador_id, modalidade, endereco_entrega, total, subtotal, taxa_entrega, taxa_ubt_pct_aplicada, taxa_ubt_valor, payment_method, status, created_at, adega_pedido_itens(nome_snapshot, quantidade, preco_unitario, subtotal, temperatura)"
              : "id, tomador_id, modalidade, endereco_entrega, total, subtotal, taxa_entrega, taxa_ubt_pct_aplicada, taxa_ubt_valor, payment_method, status, created_at, pizza_pedido_itens(tipo_item, tamanho, is_meio_a_meio, sabor_1_nome, sabor_2_nome, borda_nome, quantidade, preco_unitario, subtotal)";
          const res = await (supabase as any)
            .from(ordersTable)
            .select(selectCols)
            .eq("prestador_id", targetUid)
            .eq("payment_status", "paid")
            .order("created_at", { ascending: false })
            .limit(20);
          const rows = Array.isArray(res?.data) ? res.data : [];
          if (rows.length === 0) return { data: [] };

          const orderIds = rows.map((r: any) => String(r.id)).filter(Boolean);
          const customerIds = Array.from(
            new Set(rows.map((r: any) => r.tomador_id).filter((uid: any): uid is string => Boolean(uid))),
          );

          const customerMap = new Map<string, { nome?: string | null; telefone?: string | null }>();
          const nfseMap = new Map<string, ExtratoNfseInfo>();

          await Promise.all([
            customerIds.length > 0
              ? (async () => {
                  try {
                    const [uRes, pRes] = await Promise.all([
                      (supabase as any)
                        .from("usuarios")
                        .select("id, nome, telefone")
                        .in("id", customerIds),
                      (supabase as any)
                        .from("profiles")
                        .select("id, name, phone")
                        .in("id", customerIds),
                    ]);
                    if (Array.isArray(pRes?.data)) {
                      for (const p of pRes.data) {
                        customerMap.set(String(p.id), {
                          nome: p.name || null,
                          telefone: p.phone || null,
                        });
                      }
                    }
                    if (Array.isArray(uRes?.data)) {
                      for (const u of uRes.data) {
                        const prev = customerMap.get(String(u.id)) || {};
                        customerMap.set(String(u.id), {
                          nome: u.nome || prev.nome || null,
                          telefone: u.telefone || prev.telefone || null,
                        });
                      }
                    }
                  } catch {
                    // fallback silencioso
                  }
                })()
              : Promise.resolve(),
            orderIds.length > 0
              ? (async () => {
                  try {
                    const nfseRes = await (supabase as any)
                      .from("nfse_emissoes")
                      .select("id, origem_id, status, numero_nfse, chave_acesso, danfse_pdf_path")
                      .in("origem_id", orderIds)
                      .order("created_at", { ascending: false });
                    if (Array.isArray(nfseRes?.data)) {
                      for (const n of nfseRes.data) {
                        const key = String(n.origem_id || "");
                        if (!key || nfseMap.has(key)) continue;
                        nfseMap.set(key, {
                          id: String(n.id),
                          status: String(n.status || "pending"),
                          numero_nfse: n.numero_nfse ?? null,
                          chave_acesso: n.chave_acesso ?? null,
                          danfse_pdf_path: n.danfse_pdf_path ?? null,
                        });
                      }
                    }
                  } catch {
                    // fallback silencioso
                  }
                })()
              : Promise.resolve(),
          ]);

          const normalized: PaidOrderEntry[] = rows.map((r: any) => {
            const rawItems =
              ordersTable === "adega_pedidos" ? r.adega_pedido_itens : r.pizza_pedido_itens;
            const parsedItems: ExtratoOrderItem[] = Array.isArray(rawItems)
              ? rawItems.map((it: any) => ({
                  nome: formatExtratoOrderItemName(it),
                  quantidade: Math.max(1, Number(it.quantidade || 1)),
                  preco_unitario: Number(it.preco_unitario || 0),
                  subtotal: Number(
                    it.subtotal ?? Number(it.preco_unitario || 0) * Math.max(1, Number(it.quantidade || 1)),
                  ),
                  temperatura: it.temperatura ?? null,
                }))
              : [];
            const cust = r.tomador_id ? customerMap.get(String(r.tomador_id)) : undefined;
            return {
              id: String(r.id),
              tomador_id: r.tomador_id ?? null,
              modalidade: r.modalidade ?? null,
              endereco_entrega: r.endereco_entrega ?? null,
              total: Number(r.total || 0),
              subtotal: r.subtotal !== undefined && r.subtotal !== null ? Number(r.subtotal) : null,
              taxa_entrega:
                r.taxa_entrega !== undefined && r.taxa_entrega !== null
                  ? Number(r.taxa_entrega)
                  : null,
              taxa_ubt_pct_aplicada:
                r.taxa_ubt_pct_aplicada !== undefined && r.taxa_ubt_pct_aplicada !== null
                  ? Number(r.taxa_ubt_pct_aplicada)
                  : null,
              taxa_ubt_valor:
                r.taxa_ubt_valor !== undefined && r.taxa_ubt_valor !== null
                  ? Number(r.taxa_ubt_valor)
                  : null,
              payment_method: r.payment_method ?? null,
              status: r.status ?? null,
              created_at: String(r.created_at),
              customer_name: cust?.nome || null,
              customer_phone: cust?.telefone || null,
              items: parsedItems,
              nfse: nfseMap.get(String(r.id)) || null,
            };
          });

          return { data: normalized };
        } catch {
          return { data: [] };
        }
      };

      const [opsRes, teamRes, paidOrdersRes] = await Promise.all([
        targetUid && (normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria")
          ? (supabase as any)
              .from("prestador_pizza")
              .select(
                "aceita_entrega, aceita_retirada, taxa_entrega, permite_meio_a_meio, tamanhos_ativos, tempo_medio_preparo_min",
              )
              .eq("user_id", targetUid)
              .maybeSingle()
          : targetUid && (normCat === "adegas" || normCat === "adega")
            ? (supabase as any)
                .from("prestador_adega")
                .select("aceita_entrega, aceita_retirada, taxa_entrega")
                .eq("user_id", targetUid)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
        (supabase as any)
          .from("estabelecimento_memberships")
          .select("id, user_id, role, ativo")
          .eq("estabelecimento_id", id)
          .eq("ativo", true),
        loadPaidOrders(),
      ]);

      const loadedOps = (opsRes?.data as ProviderOpsSummary | null) || null;
      setOpsSummary(loadedOps);
      hydrateOpsForm(loadedOps);

      const rawTeam: TeamMemberSummary[] = Array.isArray(teamRes?.data)
        ? (teamRes.data as TeamMemberSummary[])
        : [];
      const memberUserIds = Array.from(
        new Set(rawTeam.map((m) => m.user_id).filter((uid): uid is string => Boolean(uid))),
      );
      const userMap = new Map<string, { nome?: string | null; email?: string | null; telefone?: string | null }>();
      if (memberUserIds.length > 0) {
        try {
          const [uRes, pRes] = await Promise.all([
            (supabase as any)
              .from("usuarios")
              .select("id, nome, email, telefone")
              .in("id", memberUserIds),
            (supabase as any)
              .from("profiles")
              .select("id, name, email, phone")
              .in("id", memberUserIds),
          ]);
          if (Array.isArray(pRes?.data)) {
            for (const p of pRes.data) {
              userMap.set(String(p.id), {
                nome: p.name || null,
                email: p.email || null,
                telefone: p.phone || null,
              });
            }
          }
          if (Array.isArray(uRes?.data)) {
            for (const u of uRes.data) {
              const prev = userMap.get(String(u.id)) || {};
              userMap.set(String(u.id), {
                nome: u.nome || prev.nome || null,
                email: u.email || prev.email || null,
                telefone: u.telefone || prev.telefone || null,
              });
            }
          }
        } catch {
          // fallback gracioso em ambientes de teste com mocks parciais
        }
      }
      setTeam(
        rawTeam.map((m) => {
          const info = m.user_id ? userMap.get(String(m.user_id)) : undefined;
          return {
            ...m,
            nome: info?.nome || m.nome || null,
            email: info?.email || m.email || null,
            telefone: info?.telefone || m.telefone || null,
          };
        }),
      );
      setPaidEntries(
        paidOrdersRes.data.filter(
          (o) => String(o.status || "").toLowerCase() !== "cancelled",
        ),
      );
    } catch (err: any) {
      toast.error(err?.message || "Erro ao carregar painel de gestão do estabelecimento.");
    } finally {
      setLoading(false);
    }
  }, [id, user?.uid, hydrateOpsForm, canViewFinancial]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resolveNfseSignedUrl = useCallback(async (pdfPath?: string | null): Promise<string | null> => {
    if (!pdfPath) return null;
    try {
      const { data, error } = await supabase.storage
        .from("nfse-docs")
        .createSignedUrl(pdfPath, 180);
      if (error || !data?.signedUrl) return null;
      return data.signedUrl;
    } catch {
      return null;
    }
  }, []);

  const handleDownloadNfsePdf = useCallback(
    async (entry: PaidOrderEntry) => {
      if (!entry.nfse?.danfse_pdf_path) {
        toast.info("DANFSe PDF ainda não disponível para este pedido.");
        return;
      }
      setBusyNfseOrderId(entry.id);
      try {
        const signedUrl = await resolveNfseSignedUrl(entry.nfse.danfse_pdf_path);
        if (!signedUrl) {
          toast.error("Não foi possível gerar o link seguro da NFS-e (PDF).");
          return;
        }
        window.open(signedUrl, "_blank", "noopener,noreferrer");
      } finally {
        setBusyNfseOrderId(null);
      }
    },
    [resolveNfseSignedUrl],
  );

  const handleSendOrderWhatsApp = useCallback(
    async (entry: PaidOrderEntry) => {
      if (!entry.customer_phone) {
        toast.info("Este comprador não possui telefone cadastrado para envio via WhatsApp.");
        return;
      }
      setBusyWhatsAppOrderId(entry.id);
      try {
        const nfseUrl =
          entry.nfse?.status === "authorized" && entry.nfse?.danfse_pdf_path
            ? await resolveNfseSignedUrl(entry.nfse.danfse_pdf_path)
            : null;
        const waUrl = buildOrderReceiptWhatsAppUrl({
          phone: entry.customer_phone,
          storeName: establishment?.nome_fantasia || "Estabelecimento UBT",
          order: entry,
          nfseSignedUrl: nfseUrl,
        });
        if (!waUrl) {
          toast.info("Telefone do comprador inválido para abertura no WhatsApp.");
          return;
        }
        window.open(waUrl, "_blank", "noopener,noreferrer");
      } finally {
        setBusyWhatsAppOrderId(null);
      }
    },
    [establishment?.nome_fantasia, resolveNfseSignedUrl],
  );

  const handleToggleSize = (size: PizzaTamanhoKey) => {
    setTamanhosAtivos((prev) => {
      if (prev.includes(size)) {
        if (prev.length <= 1) {
          toast.error("Mantenha pelo menos 1 tamanho ativo no cardápio.");
          return prev;
        }
        return prev.filter((s) => s !== size);
      }
      const next = [...prev, size];
      return PIZZA_TAMANHOS.map((t) => t.key).filter((k) => next.includes(k));
    });
  };

  const handleSaveOpsConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!establishment || (!canManageOps && !canEditModalitiesOnly) || savingOps) return;

    const payload: Record<string, any> = {
      faz_entrega: fazEntrega,
      faz_retirada: fazRetirada,
    };

    if (canManageOps) {
      const parsedTaxa = Number(taxaEntrega.replace(",", ".").trim() || "0");
      if (!Number.isFinite(parsedTaxa) || parsedTaxa < 0) {
        toast.error("Informe uma taxa de entrega válida (maior ou igual a R$ 0,00).");
        return;
      }
      payload.taxa_entrega = Number(parsedTaxa.toFixed(2));

      const normCat = String(establishment.categoria_principal || "").toLowerCase();
      const isPizzaCat = normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria";
      if (isPizzaCat) {
        payload.aceita_meio_a_meio = aceitaMeioAMeio;
        payload.tamanhos_ativos = tamanhosAtivos;
        const parsedPrep = Number(tempoPreparoMin.trim() || "40");
        if (Number.isFinite(parsedPrep) && parsedPrep >= 5) {
          payload.tempo_preparo_min = Math.round(parsedPrep);
        }
      }
    }

    setSavingOps(true);
    try {
      const { data, error } = await (supabase as any).rpc(
        "establishment_update_operational_config",
        {
          p_estabelecimento_id: establishment.id,
          p_config: payload,
        },
      );
      if (error) throw error;
      const updatedCfg = (data as any)?.config as ProviderOpsSummary | undefined;
      if (updatedCfg) {
        setOpsSummary(updatedCfg);
        hydrateOpsForm(updatedCfg);
      } else {
        setOpsSummary((prev) => ({
          aceita_entrega: fazEntrega,
          aceita_retirada: fazRetirada,
          taxa_entrega: canManageOps ? Number(payload.taxa_entrega ?? 0) : Number(prev?.taxa_entrega ?? 0),
          permite_meio_a_meio: canManageOps ? aceitaMeioAMeio : prev?.permite_meio_a_meio,
          tamanhos_ativos: canManageOps ? tamanhosAtivos : prev?.tamanhos_ativos,
        }));
      }
      toast.success(
        canManageOps
          ? "Configurações operacionais salvas com sucesso!"
          : "Modalidades de atendimento salvas com sucesso!",
      );
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível salvar as configurações operacionais.");
    } finally {
      setSavingOps(false);
    }
  };

  const normCat = String(establishment?.categoria_principal || "").toLowerCase();
  const isPizza = normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria";
  const isAdega = normCat === "adegas" || normCat === "adega";

  return (
    <div
      data-testid="estabelecimento-gerenciar-page"
      className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-12 pt-[calc(3rem+env(safe-area-inset-top))] pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        <header className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Store size={18} className="text-[#00E676] shrink-0" />
              <h1 className="font-display text-xl font-extrabold text-white m-0 truncate">
                Gerenciar — {establishment?.nome_fantasia || "Estabelecimento"}
              </h1>
            </div>
            <p className="text-xs text-zinc-400 m-0">
              Controles operacionais exclusivos da sua loja ({formatCategoryLabel(establishment?.categoria_principal || "outro")}).
            </p>
          </div>
          <HmlHeaderAvatarButton />
        </header>

        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando configurações do estabelecimento...</span>
          </div>
        ) : isPrestadorOnly ? (
          <section
            data-testid="estab-gerenciar-prestador-summary"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Store size={18} className="text-[#00E676]" />
                <h2 className="font-display text-sm font-extrabold text-white m-0">
                  Resumo do Turno
                </h2>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                  establishment?.aberto_para_pedidos
                    ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
                    : "bg-zinc-900 text-zinc-400 border-zinc-700"
                }`}
              >
                {establishment?.aberto_para_pedidos ? "Loja Aberta" : "Loja Fechada"}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between">
                <span className="text-zinc-400">Estabelecimento</span>
                <span className="text-white font-semibold">{establishment?.nome_fantasia || "—"}</span>
              </div>
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between">
                <span className="text-zinc-400">Seu Perfil</span>
                <span className="text-[#00E676] font-bold" data-testid="estab-gerenciar-prestador-role">
                  {getEstablishmentRoleLabel(effectiveRole, establishment?.categoria_principal)}
                </span>
              </div>
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between">
                <span className="text-zinc-400">Conta</span>
                <span className="text-zinc-200 font-mono">{effectiveEmail || "—"}</span>
              </div>
            </div>

            <button
              type="button"
              data-testid="estab-gerenciar-logout-btn"
              onClick={() => void handleLogout()}
              className="w-full h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-zinc-200 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut size={15} />
              <span>Sair da conta</span>
            </button>
          </section>
        ) : (
          <>
            {/* 3 Abas no topo: Operação | Equipe | Extrato */}
            <div
              role="tablist"
              data-testid="estab-gerenciar-tabs"
              className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#121215] border border-zinc-800 p-1.5"
            >
              {(
                [
                  { key: "operacao", label: "Operação", Icon: Store },
                  { key: "equipe", label: "Equipe", Icon: Users },
                  { key: "extrato", label: "Extrato", Icon: Receipt },
                ] as const
              ).map(({ key, label, Icon }) => {
                const active = activeTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`estab-gerenciar-tab-${key}`}
                    onClick={() => setActiveTab(key)}
                    className={`rounded-xl py-2.5 px-2 flex items-center justify-center gap-1.5 text-xs font-extrabold cursor-pointer border transition-colors ${
                      active
                        ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                        : "bg-transparent text-zinc-400 border-transparent hover:text-zinc-200"
                    }`}
                  >
                    <Icon size={14} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* ABA 1: OPERAÇÃO */}
            {activeTab === "operacao" && (
              <section
                data-testid="estab-gerenciar-ops-card"
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isPizza ? (
                      <Pizza size={18} className="text-[#00E676]" />
                    ) : isAdega ? (
                      <Wine size={18} className="text-[#00E676]" />
                    ) : (
                      <Store size={18} className="text-[#00E676]" />
                    )}
                    <h2 className="font-display text-sm font-extrabold text-white m-0">
                      Operação da Loja
                    </h2>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                      establishment?.aberto_para_pedidos
                        ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
                        : "bg-zinc-900 text-zinc-400 border-zinc-700"
                    }`}
                  >
                    <Power size={10} className="inline mr-1" />
                    {establishment?.aberto_para_pedidos ? "Aberto" : "Fechado"}
                  </span>
                </div>

                {canManageOps ? (
                  <form
                    onSubmit={handleSaveOpsConfig}
                    data-testid="estab-gerenciar-ops-form"
                    className="space-y-4"
                  >
                    <div className="space-y-2.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                        Modalidades de Atendimento
                      </span>

                      <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-white m-0">Entrega</p>
                          <p className="text-[11px] text-zinc-400 m-0">
                            Aceitar pedidos com entrega no endereço do cliente
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={fazEntrega}
                          aria-label="Entrega"
                          data-testid="estab-gerenciar-switch-entrega"
                          onClick={() => setFazEntrega((v) => !v)}
                          className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                            fazEntrega
                              ? "bg-[#00E676] border-[#00E676]"
                              : "bg-zinc-800 border-zinc-700"
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                              fazEntrega
                                ? "translate-x-6 bg-[#09090B]"
                                : "translate-x-1 bg-zinc-300"
                            }`}
                          />
                        </button>
                      </div>

                      <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-white m-0">Retirada no balcão</p>
                          <p className="text-[11px] text-zinc-400 m-0">
                            Permitir que o cliente retire o pedido na loja
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={fazRetirada}
                          aria-label="Retirada no balcão"
                          data-testid="estab-gerenciar-switch-retirada"
                          onClick={() => setFazRetirada((v) => !v)}
                          className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                            fazRetirada
                              ? "bg-[#00E676] border-[#00E676]"
                              : "bg-zinc-800 border-zinc-700"
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                              fazRetirada
                                ? "translate-x-6 bg-[#09090B]"
                                : "translate-x-1 bg-zinc-300"
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {fazEntrega && (
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold uppercase text-zinc-400">
                          Taxa de Entrega (Frete em R$)
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-500">
                            R$
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            data-testid="estab-gerenciar-taxa-entrega-input"
                            value={taxaEntrega}
                            onChange={(e) => setTaxaEntrega(e.target.value)}
                            placeholder="0,00"
                            className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-mono text-white outline-none"
                          />
                        </div>
                      </div>
                    )}

                    {isPizza && (
                      <div className="space-y-3 pt-2 border-t border-zinc-800/80">
                        <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="text-xs font-bold text-white m-0">
                              Aceitar Pizza Meio a Meio
                            </p>
                            <p className="text-[11px] text-zinc-400 m-0">
                              Na combinação de 2 sabores, prevalece sempre o de maior valor.
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={aceitaMeioAMeio}
                            aria-label="Aceitar Pizza Meio a Meio"
                            data-testid="estab-gerenciar-switch-meio-a-meio"
                            onClick={() => setAceitaMeioAMeio((v) => !v)}
                            className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                              aceitaMeioAMeio
                                ? "bg-[#00E676] border-[#00E676]"
                                : "bg-zinc-800 border-zinc-700"
                            }`}
                          >
                            <span
                              className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                                aceitaMeioAMeio
                                  ? "translate-x-6 bg-[#09090B]"
                                  : "translate-x-1 bg-zinc-300"
                              }`}
                            />
                          </button>
                        </div>

                        <div className="space-y-2">
                          <span className="text-[11px] font-bold uppercase text-zinc-400 block">
                            Tamanhos Disponíveis (Padrão: Broto e Grande)
                          </span>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {PIZZA_TAMANHOS.map((sz) => {
                              const selected = tamanhosAtivos.includes(sz.key);
                              const isOptional = sz.key === "media" || sz.key === "familia";
                              return (
                                <button
                                  key={sz.key}
                                  type="button"
                                  aria-pressed={selected}
                                  data-testid={`estab-gerenciar-size-${sz.key}`}
                                  onClick={() => handleToggleSize(sz.key)}
                                  className={`py-2 px-2.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                                    selected
                                      ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                                      : "bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300 opacity-75"
                                  }`}
                                >
                                  <span className="block">{sz.label}</span>
                                  <span className="text-[10px] font-mono opacity-80 block">
                                    {sz.fatias} fatias
                                  </span>
                                  {isOptional && !selected && (
                                    <span className="inline-block mt-0.5 text-[9px] uppercase tracking-wider text-zinc-500">
                                      Opcional
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      data-testid="estab-gerenciar-save-ops-btn"
                      disabled={savingOps}
                      className="w-full h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {savingOps ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Save size={14} />
                      )}
                      <span>Salvar Configurações</span>
                    </button>
                  </form>
                ) : canEditModalitiesOnly ? (
                  <form
                    onSubmit={handleSaveOpsConfig}
                    data-testid="estab-gerenciar-colaborador-modalities-form"
                    className="space-y-4"
                  >
                    <div className="space-y-2.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                        Modalidades de Atendimento
                      </span>

                      <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-white m-0">Entrega</p>
                          <p className="text-[11px] text-zinc-400 m-0">
                            Aceitar pedidos com entrega no endereço do cliente
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={fazEntrega}
                          aria-label="Entrega"
                          data-testid="estab-gerenciar-switch-entrega"
                          onClick={() => setFazEntrega((v) => !v)}
                          className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                            fazEntrega
                              ? "bg-[#00E676] border-[#00E676]"
                              : "bg-zinc-800 border-zinc-700"
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                              fazEntrega
                                ? "translate-x-6 bg-[#09090B]"
                                : "translate-x-1 bg-zinc-300"
                            }`}
                          />
                        </button>
                      </div>

                      <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-white m-0">Retirada no balcão</p>
                          <p className="text-[11px] text-zinc-400 m-0">
                            Permitir que o cliente retire o pedido na loja
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={fazRetirada}
                          aria-label="Retirada no balcão"
                          data-testid="estab-gerenciar-switch-retirada"
                          onClick={() => setFazRetirada((v) => !v)}
                          className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                            fazRetirada
                              ? "bg-[#00E676] border-[#00E676]"
                              : "bg-zinc-800 border-zinc-700"
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                              fazRetirada
                                ? "translate-x-6 bg-[#09090B]"
                                : "translate-x-1 bg-zinc-300"
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      data-testid="estab-gerenciar-save-modalities-btn"
                      disabled={savingOps}
                      className="w-full h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {savingOps ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Save size={14} />
                      )}
                      <span>Salvar Modalidades</span>
                    </button>
                  </form>
                ) : (
                  <div className="grid grid-cols-1 gap-3 text-xs">
                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
                      <span className="text-[10px] font-bold uppercase text-zinc-500 block">
                        Modalidades
                      </span>
                      <span className="text-white font-semibold mt-1 block">
                        {opsSummary
                          ? [
                              opsSummary.aceita_entrega && "Entrega",
                              opsSummary.aceita_retirada && "Retirada no balcão",
                            ]
                              .filter(Boolean)
                              .join(" · ") || "Configurar no painel"
                          : "Entrega · Retirada no balcão"}
                      </span>
                    </div>
                  </div>
                )}

                <div className="pt-1 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => navigate(`/app/estabelecimento/${id}/cardapio`)}
                    className="w-full h-10 px-4 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-700 text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Truck size={15} className="text-[#00E676]" />
                    <span>Abrir Cardápio da Loja</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/app/estabelecimento/${id}/config`)}
                    className="w-full h-9 px-4 rounded-xl bg-transparent hover:bg-zinc-900/70 border border-zinc-800 text-[11px] font-semibold text-zinc-400 hover:text-zinc-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Settings size={13} />
                    <span>Chave PIX e Mercado Pago estão em Config</span>
                  </button>
                </div>
              </section>
            )}

            {/* ABA 2: EQUIPE */}
            {activeTab === "equipe" && (
              <section
                data-testid="estab-gerenciar-equipe-section"
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Users size={16} className="text-[#00E676] shrink-0" />
                    <h2 className="font-display text-sm font-extrabold text-white m-0 truncate">
                      Equipe Vinculada
                    </h2>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#00E676]/12 border border-[#00E676]/30 text-[11px] font-mono font-bold text-[#00E676] shrink-0">
                    {team.length} ativo(s)
                  </span>
                </div>
                <p className="text-xs text-zinc-400 m-0">
                  {team.length > 0
                    ? `Perfis ativos: ${Array.from(
                        new Set(
                          team.map((m) =>
                            getEstablishmentRoleLabel(m.role, establishment?.categoria_principal),
                          ),
                        ),
                      ).join(", ")}.`
                    : "Nenhum integrante vinculado ainda."}
                </p>

                {team.length > 0 && (
                  <div className="space-y-2">
                    {team.map((m) => {
                      const roleLabel = getEstablishmentRoleLabel(
                        m.role,
                        establishment?.categoria_principal,
                      );
                      const displayName =
                        (m.nome && m.nome.trim()) ||
                        (m.email ? m.email.split("@")[0] : null) ||
                        roleLabel;
                      const contactSub = [m.email, m.telefone].filter(Boolean).join(" · ");
                      return (
                        <div
                          key={m.id}
                          data-testid={`estab-gerenciar-team-row-${m.id}`}
                          className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-white m-0 truncate">{displayName}</p>
                            {contactSub && (
                              <p className="text-[11px] text-zinc-400 m-0 mt-0.5 truncate">
                                {contactSub}
                              </p>
                            )}
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[10px] font-bold text-[#00E676] shrink-0">
                            {roleLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {canManageOps && (
                  <button
                    type="button"
                    onClick={() => navigate(`/app/estabelecimento/${id}/admin`)}
                    className="w-full h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Users size={15} />
                    <span>Gerenciar Gestores, Colaboradores &amp; Entregadores</span>
                  </button>
                )}
              </section>
            )}

            {/* ABA 3: EXTRATO */}
            {activeTab === "extrato" && (
              <section
                data-testid="estab-gerenciar-entradas-section"
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
              >
                {canViewFinancial ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-sm font-extrabold text-white m-0">
                          Entradas (Pedidos Pagos)
                        </h2>
                        <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                          Histórico recente de pedidos pagos da loja
                        </p>
                      </div>
                      <div className="text-right">
                        <span
                          data-testid="estab-gerenciar-entradas-total"
                          className="font-mono text-sm font-black text-white block"
                        >
                          Bruto R${" "}
                          {paidEntries
                            .reduce((acc, o) => acc + Number(o.total || 0), 0)
                            .toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                        </span>
                        <span
                          data-testid="estab-gerenciar-entradas-liquido"
                          className="font-mono text-xs font-extrabold text-[#00E676] block"
                        >
                          Líq. R${" "}
                          {paidEntries
                            .reduce((acc, o) => {
                              const freight = Number(o.taxa_entrega || 0);
                              const productsSub =
                                o.subtotal !== null && o.subtotal !== undefined
                                  ? Number(o.subtotal)
                                  : Math.max(0, Number(o.total || 0) - freight);
                              const ubtFee =
                                o.taxa_ubt_valor !== null &&
                                o.taxa_ubt_valor !== undefined &&
                                Number(o.taxa_ubt_valor) > 0
                                  ? Number(o.taxa_ubt_valor)
                                  : roundCurrency2(
                                      productsSub *
                                        ((o.taxa_ubt_pct_aplicada && Number(o.taxa_ubt_pct_aplicada) > 0
                                          ? Number(o.taxa_ubt_pct_aplicada)
                                          : split.ubtTotalFeePercent) /
                                          100),
                                    );
                              return roundCurrency2(acc + Math.max(0, productsSub - ubtFee) + freight);
                            }, 0)
                            .toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                        </span>
                      </div>
                    </div>

                    {paidEntries.length === 0 ? (
                      <p className="text-xs text-zinc-500 m-0 py-2">
                        Nenhum pedido pago registrado ainda.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {paidEntries.map((entry) => {
                          const nfseAuthorized =
                            entry.nfse?.status === "authorized" &&
                            Boolean(entry.nfse?.danfse_pdf_path);
                          const nfseStatusLabel =
                            entry.nfse?.status === "authorized"
                              ? "NFS-e autorizada"
                              : entry.nfse?.status === "pending" ||
                                  entry.nfse?.status === "processing"
                                ? "NFS-e pendente"
                                : "Não emitida";

                          const freight = Number(entry.taxa_entrega || 0);
                          const productsSub =
                            entry.subtotal !== null && entry.subtotal !== undefined
                              ? Number(entry.subtotal)
                              : Math.max(0, Number(entry.total || 0) - freight);
                          const appliedPct =
                            entry.taxa_ubt_pct_aplicada !== null &&
                            entry.taxa_ubt_pct_aplicada !== undefined &&
                            Number(entry.taxa_ubt_pct_aplicada) > 0
                              ? Number(entry.taxa_ubt_pct_aplicada)
                              : split.ubtTotalFeePercent;
                          const ubtFee =
                            entry.taxa_ubt_valor !== null &&
                            entry.taxa_ubt_valor !== undefined &&
                            Number(entry.taxa_ubt_valor) > 0
                              ? roundCurrency2(Number(entry.taxa_ubt_valor))
                              : roundCurrency2(productsSub * (appliedPct / 100));
                          const netReceived = roundCurrency2(
                            Math.max(0, productsSub - ubtFee) + freight,
                          );

                          return (
                            <div
                              key={entry.id}
                              data-testid={`estab-gerenciar-entrada-${entry.id}`}
                              className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2.5 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-bold text-white m-0">
                                    Pedido #{entry.id.slice(0, 8).toUpperCase()}
                                    {entry.customer_name ? (
                                      <span className="font-normal text-zinc-400">
                                        {" "}
                                        · {entry.customer_name}
                                      </span>
                                    ) : null}
                                  </p>
                                  <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                                    {formatPaymentMethodLabel(entry.payment_method)} ·{" "}
                                    {formatOrderStatusPtBr(entry.status)} ·{" "}
                                    {new Date(entry.created_at).toLocaleString("pt-BR", {
                                      timeZone: "America/Sao_Paulo",
                                      dateStyle: "short",
                                      timeStyle: "short",
                                    })}
                                  </p>
                                </div>
                                <div className="text-right font-mono shrink-0">
                                  <span className="font-extrabold text-[#00E676] block">
                                    Líq. R${" "}
                                    {netReceived.toLocaleString("pt-BR", {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                  </span>
                                  <span className="text-[10px] text-zinc-400 block">
                                    Bruto R${" "}
                                    {Number(entry.total || 0).toLocaleString("pt-BR", {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                  </span>
                                </div>
                              </div>

                              {/* Composição Bruto / Taxa UBT / Líquido recebido */}
                              <div
                                data-testid={`estab-extrato-split-${entry.id}`}
                                className="rounded-lg bg-[#121215] border border-zinc-800/80 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono"
                              >
                                <span className="text-zinc-300">
                                  Bruto:{" "}
                                  <strong className="text-white">
                                    R${" "}
                                    {Number(entry.total || 0).toLocaleString("pt-BR", {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                  </strong>
                                </span>
                                <span className="text-amber-300">
                                  Taxa UBT ({formatSplitPercentPtBr(appliedPct)}): -R${" "}
                                  {ubtFee.toLocaleString("pt-BR", {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}
                                </span>
                                <span className="text-[#00E676] font-bold">
                                  Líquido recebido: R${" "}
                                  {netReceived.toLocaleString("pt-BR", {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}
                                  {freight > 0
                                    ? ` (incl. frete R$ ${freight.toFixed(2).replace(".", ",")})`
                                    : ""}
                                </span>
                              </div>

                              {/* Ações do Extrato: Recibo, NFS-e (PDF) e Enviar via WhatsApp */}
                              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-800/80">
                                <button
                                  type="button"
                                  data-testid={`estab-extrato-receipt-btn-${entry.id}`}
                                  onClick={() => setReceiptModalOrder(entry)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#121215] hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-white inline-flex items-center gap-1 cursor-pointer transition font-sans"
                                >
                                  <Receipt size={12} className="text-amber-300" />
                                  <span>Recibo</span>
                                </button>

                                {nfseAuthorized ? (
                                  <button
                                    type="button"
                                    data-testid={`estab-extrato-nfse-btn-${entry.id}`}
                                    disabled={busyNfseOrderId === entry.id}
                                    onClick={() => void handleDownloadNfsePdf(entry)}
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/45 text-[11px] font-extrabold text-amber-200 inline-flex items-center gap-1 cursor-pointer transition disabled:opacity-50 font-sans"
                                  >
                                    {busyNfseOrderId === entry.id ? (
                                      <Loader2 size={12} className="animate-spin" />
                                    ) : (
                                      <FileText size={12} />
                                    )}
                                    <span>Baixar NFS-e (PDF)</span>
                                  </button>
                                ) : (
                                  <span
                                    data-testid={`estab-extrato-nfse-status-${entry.id}`}
                                    className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-[10px] font-semibold text-zinc-400 inline-flex items-center gap-1"
                                  >
                                    <FileText size={11} className="text-zinc-500" />
                                    <span>{nfseStatusLabel}</span>
                                  </span>
                                )}

                                <button
                                  type="button"
                                  data-testid={`estab-extrato-whatsapp-btn-${entry.id}`}
                                  disabled={busyWhatsAppOrderId === entry.id}
                                  onClick={() => void handleSendOrderWhatsApp(entry)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/45 text-[11px] font-extrabold text-[#00E676] inline-flex items-center gap-1 cursor-pointer transition disabled:opacity-50 font-sans"
                                >
                                  {busyWhatsAppOrderId === entry.id ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    <MessageCircle size={12} />
                                  )}
                                  <span>Enviar via WhatsApp</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-zinc-400 m-0 py-2">
                    O extrato financeiro completo é visível apenas para Gestão e Gerência.
                  </p>
                )}
              </section>
            )}
          </>
        )}
      </div>

      {/* Modal de Recibo Estruturado do Pedido (Dark Gamer/Bet mobile-first) */}
      {receiptModalOrder && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="estab-extrato-receipt-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Receipt size={18} className="text-amber-300 shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-sans text-sm font-extrabold text-white m-0 truncate">
                    Recibo do Pedido #{receiptModalOrder.id.slice(0, 8).toUpperCase()}
                  </h3>
                  <p className="text-[11px] text-zinc-400 m-0 truncate">
                    {establishment?.nome_fantasia || "Estabelecimento UBT"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Fechar recibo"
                onClick={() => setReceiptModalOrder(null)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 text-xs">
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Data / Hora</span>
                  <span className="font-mono text-white">
                    {new Date(receiptModalOrder.created_at).toLocaleString("pt-BR", {
                      timeZone: "America/Sao_Paulo",
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Cliente</span>
                  <span className="font-bold text-white">
                    {receiptModalOrder.customer_name || "Cliente UBT"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Pagamento</span>
                  <span className="font-bold text-[#00E676]">
                    {formatPaymentMethodLabel(receiptModalOrder.payment_method)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Modalidade</span>
                  <span className="text-white">
                    {receiptModalOrder.modalidade === "retirada"
                      ? "Retirada no balcão"
                      : "Entrega"}
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-400 m-0">
                  Itens / Combos
                </p>
                {receiptModalOrder.items && receiptModalOrder.items.length > 0 ? (
                  <div className="space-y-1.5">
                    {receiptModalOrder.items.map((it, idx) => (
                      <div
                        key={`${it.nome}-${idx}`}
                        className="flex items-center justify-between gap-2 text-zinc-200"
                      >
                        <span className="min-w-0 truncate">
                          {it.quantidade}x {it.nome}
                          {it.temperatura === "gelada"
                            ? " (Gelada)"
                            : it.temperatura === "natural"
                              ? " (Natural)"
                              : ""}
                        </span>
                        <span className="font-mono text-white shrink-0">
                          R${" "}
                          {Number(it.subtotal || it.preco_unitario * it.quantidade).toLocaleString(
                            "pt-BR",
                            { minimumFractionDigits: 2, maximumFractionDigits: 2 },
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-zinc-400 m-0">
                    Pedido #{receiptModalOrder.id.slice(0, 8).toUpperCase()}
                  </p>
                )}

                <div className="pt-2 border-t border-zinc-800 space-y-1">
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Subtotal produtos</span>
                    <span className="font-mono text-zinc-200">
                      R${" "}
                      {Number(
                        receiptModalOrder.subtotal ??
                          Math.max(
                            0,
                            Number(receiptModalOrder.total || 0) -
                              Number(receiptModalOrder.taxa_entrega || 0),
                          ),
                      ).toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Frete</span>
                    <span className="font-mono text-zinc-200">
                      R${" "}
                      {Number(receiptModalOrder.taxa_entrega || 0).toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm font-extrabold text-white pt-1">
                    <span>Total Pago</span>
                    <span className="font-mono text-[#00E676]">
                      R${" "}
                      {Number(receiptModalOrder.total || 0).toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </div>
              </div>

              {receiptModalOrder.nfse?.status === "authorized" && (
                <div className="rounded-xl bg-amber-400/10 border border-amber-400/35 p-3 space-y-1">
                  <p className="text-[11px] font-extrabold text-amber-200 m-0">
                    NFS-e Autorizada
                    {receiptModalOrder.nfse.numero_nfse
                      ? ` · Nº ${receiptModalOrder.nfse.numero_nfse}`
                      : ""}
                  </p>
                  {receiptModalOrder.nfse.chave_acesso && (
                    <p className="text-[10px] font-mono text-amber-100/80 break-all m-0">
                      Chave: {receiptModalOrder.nfse.chave_acesso}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/90 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="estab-receipt-download-btn"
                  onClick={() =>
                    downloadOrderReceiptTextFile(
                      receiptModalOrder,
                      establishment?.nome_fantasia || "Estabelecimento UBT",
                    )
                  }
                  className="px-3 py-2 rounded-xl bg-[#121215] hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer font-sans"
                >
                  <Download size={13} />
                  <span>Baixar</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-2 rounded-xl bg-[#121215] hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer font-sans"
                >
                  <Printer size={13} />
                  <span>Imprimir</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleSendOrderWhatsApp(receiptModalOrder)}
                className="px-3.5 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer font-sans"
              >
                <MessageCircle size={13} />
                <span>WhatsApp</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
