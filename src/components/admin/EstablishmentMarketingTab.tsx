import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  FileDown,
  Instagram,
  Loader2,
  MessageCircle,
  QrCode,
  RefreshCw,
  Share2,
  TrendingUp,
  Users,
} from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { getAppOrigin } from "@/lib/appUrl";
import { exportEstablishmentDisplayPdf } from "@/lib/establishmentMarketingPdf";

export interface EstablishmentMarketingStats {
  total: number;
  ultimos_7_dias: number;
  ultimos_30_dias: number;
}

export interface EstablishmentMarketingTabProps {
  estabelecimentoId: string;
  nomeFantasia: string;
  codigoApadrinhamento: string;
}

interface WhatsAppTemplateItem {
  id: string;
  title: string;
  contextLabel: string;
  defaultMessage: string;
}

export function buildEstablishmentReferralUrl(codigoApadrinhamento: string): string {
  const baseOrigin = (
    getAppOrigin() ||
    (typeof window !== "undefined" ? window.location.origin : "https://ubtservicos.com.br")
  ).replace(/\/+$/, "");
  const cleanCode = encodeURIComponent(String(codigoApadrinhamento || "").trim());
  return `${baseOrigin}/?ref=${cleanCode}`;
}

export function EstablishmentMarketingTab({
  estabelecimentoId,
  nomeFantasia,
  codigoApadrinhamento,
}: EstablishmentMarketingTabProps) {
  const [stats, setStats] = useState<EstablishmentMarketingStats>({
    total: 0,
    ultimos_7_dias: 0,
    ultimos_30_dias: 0,
  });
  const [loadingStats, setLoadingStats] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const referralUrl = useMemo(
    () => buildEstablishmentReferralUrl(codigoApadrinhamento),
    [codigoApadrinhamento],
  );

  const initialTemplates = useMemo<WhatsAppTemplateItem[]>(
    () => [
      {
        id: "balcao",
        title: "Convite no Balcão / Pós-atendimento",
        contextLabel: "Ideal para enviar logo após o atendimento presencial",
        defaultMessage: `Oi! Obrigado pela visita na ${nomeFantasia}! 🙌 Agora também estamos na UBT Serviços, o superapp de Ubatuba com atendimento direto e taxas justas. Faça seu cadastro gratuito pelo nosso convite oficial: ${referralUrl}`,
      },
      {
        id: "grupos",
        title: "Divulgação em Grupos de Bairro / Transmissão",
        contextLabel: "Ideal para grupos de moradores, condomínios e listas",
        defaultMessage: `Atenção Ubatuba! 🌴 A ${nomeFantasia} já faz parte da UBT Serviços! Peça serviços locais, apoie o comércio da cidade e cadastre-se agora pelo nosso link oficial de parceiro: ${referralUrl}`,
      },
      {
        id: "vip",
        title: "Convite VIP · Link UBT",
        contextLabel: "Ideal para clientes fiéis, amigos e vizinhos",
        defaultMessage: `Olá! Estou te enviando um convite VIP da ${nomeFantasia} para entrar na UBT Serviços de Ubatuba 🚀 Cadastre-se grátis pelo nosso Link UBT e aproveite tudo na cidade: ${referralUrl}`,
      },
    ],
    [nomeFantasia, referralUrl],
  );

  const [messages, setMessages] = useState<Record<string, string>>({});

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const tpl of initialTemplates) {
      next[tpl.id] = tpl.defaultMessage;
    }
    setMessages(next);
  }, [initialTemplates]);

  const instagramCaption = useMemo(
    () =>
      `A ${nomeFantasia} já está na UBT Serviços! 🌴⚡\nFortalecendo o comércio local de Ubatuba com atendimento direto e justo.\n👉 Cadastre-se pelo nosso link oficial (na bio ou acesse): ${referralUrl}\n#Ubatuba #UBTServicos #ComercioLocal`,
    [nomeFantasia, referralUrl],
  );

  const fetchStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const { data, error } = await (supabase as any).rpc(
        "admin_get_establishment_marketing_stats",
        { p_estabelecimento_id: estabelecimentoId },
      );
      if (error) throw error;
      if (data && typeof data === "object") {
        setStats({
          total: Number(data.total || 0),
          ultimos_7_dias: Number(data.ultimos_7_dias || 0),
          ultimos_30_dias: Number(data.ultimos_30_dias || 0),
        });
      }
    } catch (err: any) {
      console.warn("[EstablishmentMarketingTab] Falha ao carregar stats:", err);
      toast.error(err?.message || "Não foi possível carregar estatísticas de apadrinhamento.");
    } finally {
      setLoadingStats(false);
    }
  }, [estabelecimentoId]);

  useEffect(() => {
    void fetchStats();
  }, [fetchStats]);

  const copyText = async (text: string, key: string, successLabel: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success(successLabel);
      setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      toast.error("Não foi possível copiar para a área de transferência.");
    }
  };

  const getQrDataUrl = (): string | null => {
    const canvas = document.getElementById(
      `estab-qr-canvas-${estabelecimentoId}`,
    ) as HTMLCanvasElement | null;
    if (!canvas || typeof canvas.toDataURL !== "function") return null;
    try {
      return canvas.toDataURL("image/png");
    } catch {
      return null;
    }
  };

  const handleDownloadQrPng = () => {
    const dataUrl = getQrDataUrl();
    if (!dataUrl) {
      toast.error("QR Code ainda não disponível para download.");
      return;
    }
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `qrcode-${codigoApadrinhamento}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast.success("QR Code (PNG) baixado!");
  };

  const handleDownloadDisplayPdf = () => {
    setExportingPdf(true);
    try {
      const qrDataUrl = getQrDataUrl();
      const fileName = exportEstablishmentDisplayPdf({
        nomeFantasia,
        codigoApadrinhamento,
        referralUrl,
        qrDataUrl,
      });
      toast.success(`Display de Balcão gerado (${fileName})!`);
    } catch (err: any) {
      console.error("[EstablishmentMarketingTab] Erro ao gerar PDF:", err);
      toast.error("Não foi possível gerar o PDF de balcão.");
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div data-testid="estab-tab-marketing-panel" className="space-y-6">
      {/* 1. Indicadores Reais de Apadrinhamento */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-bold text-base text-white">
              Indicadores do Link UBT
            </h2>
            <p className="text-xs text-zinc-400">
              Cadastros atribuídos ao Link UBT{" "}
              <span className="font-mono text-[#00E676]">{codigoApadrinhamento}</span> — quem entra por ele gera ganhos sobre compras e/ou vendas na plataforma.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchStats()}
            disabled={loadingStats}
            className="h-9 px-3 rounded-xl bg-[#121215] hover:bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? "animate-spin text-[#00E676]" : ""}`} />
            <span>Atualizar</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div
            data-testid="marketing-stat-total"
            className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-4 flex items-center justify-between"
          >
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Total de Cadastros Apadrinhados
              </p>
              <p className="font-display text-3xl font-extrabold text-[#00E676] mt-1">
                {loadingStats ? "—" : stats.total}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#00E676]/12 border border-[#00E676]/30 flex items-center justify-center text-[#00E676]">
              <Users className="w-5 h-5" />
            </div>
          </div>

          <div
            data-testid="marketing-stat-7d"
            className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-4 flex items-center justify-between"
          >
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Últimos 7 dias
              </p>
              <p className="font-display text-3xl font-extrabold text-white mt-1">
                {loadingStats ? "—" : stats.ultimos_7_dias}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-sky-500/12 border border-sky-500/30 flex items-center justify-center text-sky-300">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>

          <div
            data-testid="marketing-stat-30d"
            className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-4 flex items-center justify-between"
          >
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Últimos 30 dias
              </p>
              <p className="font-display text-3xl font-extrabold text-white mt-1">
                {loadingStats ? "—" : stats.ultimos_30_dias}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/30 flex items-center justify-center text-emerald-300">
              <Share2 className="w-5 h-5" />
            </div>
          </div>
        </div>
      </div>

      {/* 2. QR Code & Link Oficial + Kit Impresso */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 flex flex-col items-center text-center space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#00E676]">
            <QrCode className="w-4 h-4" />
            <span>QR Code Oficial · Link UBT</span>
          </div>

          <div
            data-testid="marketing-qr-box"
            className="p-4 rounded-2xl bg-white shadow-[0_0_30px_rgba(0,230,118,0.18)]"
          >
            <QRCodeCanvas
              id={`estab-qr-canvas-${estabelecimentoId}`}
              value={referralUrl}
              size={200}
              level="H"
              includeMargin
            />
          </div>

          <div className="w-full space-y-2">
            <div
              data-testid="marketing-referral-url"
              className="px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-800 text-xs font-mono text-[#00E676] break-all select-all"
            >
              {referralUrl}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="marketing-btn-copy-link"
                onClick={() => void copyText(referralUrl, "link", "Link oficial copiado!")}
                className="h-10 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d46c] text-[#09090B] font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedKey === "link" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === "link" ? "Copiado!" : "Copiar Link"}</span>
              </button>

              <button
                type="button"
                data-testid="marketing-btn-download-qr"
                onClick={handleDownloadQrPng}
                className="h-10 px-3 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-700 text-zinc-100 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#00E676]" />
                <span>Baixar QR Code (PNG)</span>
              </button>
            </div>

            <button
              type="button"
              data-testid="marketing-btn-download-pdf"
              disabled={exportingPdf}
              onClick={handleDownloadDisplayPdf}
              className="w-full h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-[#00E676]/40 text-[#00E676] font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
            >
              {exportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
              <span>Baixar Display de Balcão / Cartaz (PDF)</span>
            </button>
          </div>
        </div>

        {/* 3. Legenda Instagram + Templates WhatsApp */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-pink-500/15 border border-pink-500/30 flex items-center justify-center text-pink-400">
                  <Instagram className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-sm text-white">
                    Legenda Pronta para Instagram / Bio
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Pronta para colar em posts, stories ou descrição da bio.
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="marketing-btn-copy-instagram"
                onClick={() =>
                  void copyText(instagramCaption, "instagram", "Legenda para Instagram copiada!")
                }
                className="h-9 px-3 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-700 text-xs font-semibold text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copiedKey === "instagram" ? (
                  <Check className="w-3.5 h-3.5 text-[#00E676]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#00E676]" />
                )}
                <span>{copiedKey === "instagram" ? "Copiado!" : "Copiar Legenda"}</span>
              </button>
            </div>
            <pre
              data-testid="marketing-instagram-caption"
              className="whitespace-pre-wrap font-sans text-xs text-zinc-300 bg-[#09090B] border border-zinc-800 rounded-xl p-3.5 leading-relaxed"
            >
              {instagramCaption}
            </pre>
          </div>

          <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676]">
                <MessageCircle className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display font-bold text-sm text-white">
                  Mensagens Prontas para WhatsApp
                </h3>
                <p className="text-[11px] text-zinc-400">
                  Personalizadas automaticamente com {nomeFantasia} e seu link oficial — edite se quiser antes de enviar.
                </p>
              </div>
            </div>

            <div className="space-y-3.5">
              {initialTemplates.map((tpl) => {
                const textVal = messages[tpl.id] ?? tpl.defaultMessage;
                const waHref = `https://wa.me/?text=${encodeURIComponent(textVal)}`;
                return (
                  <div
                    key={tpl.id}
                    data-testid={`marketing-wa-template-${tpl.id}`}
                    className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5"
                  >
                    <div>
                      <div className="text-xs font-bold text-white">{tpl.title}</div>
                      <div className="text-[11px] text-zinc-500">{tpl.contextLabel}</div>
                    </div>

                    <textarea
                      rows={3}
                      aria-label={tpl.title}
                      value={textVal}
                      onChange={(e) =>
                        setMessages((prev) => ({ ...prev, [tpl.id]: e.target.value }))
                      }
                      className="w-full rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] p-2.5 text-xs text-zinc-200 outline-none resize-y leading-relaxed"
                    />

                    <div className="flex items-center justify-end gap-2 flex-wrap">
                      <button
                        type="button"
                        data-testid={`marketing-wa-copy-${tpl.id}`}
                        onClick={() =>
                          void copyText(textVal, `wa-${tpl.id}`, "Mensagem copiada!")
                        }
                        className="h-8 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedKey === `wa-${tpl.id}` ? (
                          <Check className="w-3.5 h-3.5 text-[#00E676]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === `wa-${tpl.id}` ? "Copiada!" : "Copiar Mensagem"}</span>
                      </button>

                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`marketing-wa-send-${tpl.id}`}
                        className="h-8 px-3 rounded-lg bg-[#00E676] hover:bg-[#00d46c] text-[#09090B] font-bold text-xs inline-flex items-center gap-1.5 no-underline"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Enviar no WhatsApp</span>
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
