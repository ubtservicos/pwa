import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { Key, Trash2, Plus, Users, CreditCard, Shield, CheckCircle2, Unlink, ExternalLink, RefreshCw } from "lucide-react";
import { useTheme } from "@/hooks/useTheme";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import PageHeader from "@/components/settings/PageHeader";
import SettingsGroup from "@/components/settings/SettingsGroup";
import SectionHeader from "@/components/settings/SectionHeader";
import BottomSheet from "@/components/settings/BottomSheet";
import Toast from "@/components/auth/Toast";
import { useSimpleToast } from "@/hooks/useToast2";
import {
  MercadoPagoConnectModal,
  MP_RETURN_TO_STORAGE_KEY,
} from "@/components/MercadoPagoConnectModal";
import { clearActivationStatusCache } from "@/hooks/useActivationStatus";
import {
  maskCPF,
  maskPhone,
  maskCardNumber,
  maskExpiry,
  maskCNPJ,
  maskEVP,
  isValidCPF,
  isValidCNPJ,
  isValidEmail,
  isValidPixPhone,
  isValidEVP,
} from "@/utils/masks";

type PixKeyLabel = "CPF" | "CNPJ" | "E-mail" | "Telefone" | "Chave Aleatória (EVP)";
type PixKey = { id: string; tipo: PixKeyLabel; valor: string };
type Card = { id: string; bandeira: string; final: string; vence: string };

function mapDbPixTipoToLabel(raw?: string | null): PixKeyLabel {
  const t = String(raw || "cpf").toLowerCase().trim();
  if (t === "aleatoria" || t === "aleatória" || t === "evp" || t === "random" || t === "chave_aleatoria") {
    return "Chave Aleatória (EVP)";
  }
  if (t === "cnpj") return "CNPJ";
  if (t === "email" || t === "e-mail") return "E-mail";
  if (t === "telefone" || t === "celular" || t === "phone") return "Telefone";
  return "CPF";
}

function mapPixLabelToDbTipo(label: PixKeyLabel): string {
  switch (label) {
    case "Chave Aleatória (EVP)":
      return "aleatoria";
    case "E-mail":
      return "email";
    case "Telefone":
      return "telefone";
    case "CNPJ":
      return "cnpj";
    case "CPF":
    default:
      return "cpf";
  }
}

interface MpAccountData {
  status: string;
  connected_at?: string;
  mercado_pago_user_id?: string;
  ambiente?: string;
}

const ConfigFinanceiroPage = () => {
  const t = useTheme();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const { toast, showToast } = useSimpleToast();

  const [pixKeys, setPixKeys] = useState<PixKey[]>([]);
  const [cards, setCards] = useState<Card[]>([]);

  const [showPixModal, setShowPixModal] = useState(false);
  const [pixTipo, setPixTipo] = useState<PixKeyLabel>("CPF");
  const [pixValor, setPixValor] = useState("");
  const [pixError, setPixError] = useState("");
  const [savingPix, setSavingPix] = useState(false);

  const [showCardModal, setShowCardModal] = useState(false);
  const [cardNumber, setCardNumber] = useState("");
  const [cardHolder, setCardHolder] = useState("");
  const [cardExpiry, setCardExpiry] = useState("");
  const [cardCvv, setCardCvv] = useState("");
  const [cardCpfCnpj, setCardCpfCnpj] = useState("");

  // Mercado Pago Marketplace Account State
  const [mpAccount, setMpAccount] = useState<MpAccountData | null>(null);
  const [loadingMp, setLoadingMp] = useState(true);
  const [isConnectingMp, setIsConnectingMp] = useState(false);
  const [showMpConnectModal, setShowMpConnectModal] = useState(false);
  const [mpOAuthError, setMpOAuthError] = useState<string | null>(null);
  const oauthCodeHandledRef = useRef<string | null>(null);

  const [providerAssoc, setProviderAssoc] = useState<any[]>([]);
  const [allAssocs, setAllAssocs] = useState<any[]>([]);
  const [showAssocModal, setShowAssocModal] = useState(false);
  const [selectedServiceType, setSelectedServiceType] = useState("mototaxi");
  const [selectedAssocId, setSelectedAssocId] = useState("");
  const [changeReason, setChangeReason] = useState("");

  const detectCardBrand = (num: string): string => {
    const clean = num.replace(/\D/g, "");
    if (clean.startsWith("4")) return "Visa";
    if (/^5[1-5]/.test(clean) || /^2[2-7]/.test(clean)) return "Mastercard";
    if (/^3[47]/.test(clean)) return "Amex";
    if (/^(6011|622|64|65)/.test(clean) || /^50(67|90)/.test(clean) || /^63(62|63)/.test(clean)) return "Elo";
    return "Elo";
  };

  useEffect(() => {
    try {
      const savedPix = localStorage.getItem("ubt_pix_keys_user");
      if (savedPix) setPixKeys(JSON.parse(savedPix));
      const savedCards = localStorage.getItem("ubt_cards_user");
      if (savedCards) setCards(JSON.parse(savedCards));
    } catch (e) {
      console.error(e);
    }
  }, []);

  // Fetch Mercado Pago Connection and Associations
  useEffect(() => {
    if (!user?.uid) return;

    const loadFinancialData = async () => {
      setLoadingMp(true);
      try {
        // 0. Sincroniza chave PIX oficial de public.usuarios (suporta contas legadas via get_my_cadastral_profile)
        let uPix: { chave_pix?: string | null; tipo_chave_pix?: string | null } | null = null;
        try {
          const { data: rpcProf, error: rpcProfErr } = await supabase.rpc("get_my_cadastral_profile");
          if (!rpcProfErr && rpcProf && typeof rpcProf === "object") {
            uPix = rpcProf as { chave_pix?: string | null; tipo_chave_pix?: string | null };
          }
        } catch {
          // Fallback direto abaixo
        }
        if (!uPix) {
          const { data: directPix } = await supabase
            .from("usuarios")
            .select("chave_pix, tipo_chave_pix")
            .eq("id", user.uid)
            .maybeSingle();
          uPix = directPix;
        }
        if (uPix?.chave_pix && String(uPix.chave_pix).trim()) {
          const mappedTipo = mapDbPixTipoToLabel(uPix.tipo_chave_pix);
          const dbValor = String(uPix.chave_pix).trim();
          setPixKeys((prev) => {
            const withoutOldDb = prev.filter((k) => k.id !== "db-pix" && k.valor !== dbValor);
            const merged: PixKey[] = [{ id: "db-pix", tipo: mappedTipo, valor: dbValor }, ...withoutOldDb];
            localStorage.setItem("ubt_pix_keys_user", JSON.stringify(merged));
            return merged;
          });
        }

        // 1. Check Mercado Pago OAuth Account in marketplace_accounts
        const { data: mpData, error: mpErr } = await supabase
          .from("marketplace_accounts")
          .select("status, connected_at, mercado_pago_user_id, ambiente")
          .eq("user_id", user.uid)
          .eq("status", "CONNECTED")
          .order("connected_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (mpData) {
          setMpAccount(mpData as MpAccountData);
        } else {
          setMpAccount(null);
        }

        // 2. Check for OAuth callback code or error in URL search params
        const searchParams = new URLSearchParams(window.location.search);
        const oauthError = searchParams.get("error");
        const oauthErrorDesc = searchParams.get("error_description");
        const code = searchParams.get("code");
        const state = searchParams.get("state");

        if (oauthError) {
          const friendlyErr =
            oauthError === "access_denied"
              ? "Autorização cancelada no Mercado Pago. Tente novamente usando sua conta pessoal/comercial."
              : oauthErrorDesc
                ? `Não foi possível conectar ao Mercado Pago: ${oauthErrorDesc}`
                : "Não foi possível conectar ao Mercado Pago. Verifique se está logado na sua conta pessoal/comercial (não a conta administradora da UBT).";
          setMpOAuthError(friendlyErr);
          showToast(friendlyErr);
          window.history.replaceState({}, document.title, window.location.pathname);
        } else if (code && oauthCodeHandledRef.current !== code) {
          oauthCodeHandledRef.current = code;
          await handleExchangeCode(code, state);
        }

        // 3. Associations
        const { data: assocData } = await supabase
          .from("provider_associations")
          .select("service_type, association_id, associations(name)")
          .eq("provider_id", user.uid);
        
        if (assocData) {
          setProviderAssoc(assocData);
        }

        const { data: allAssocData } = await supabase
          .from("associations")
          .select("*")
          .eq("is_active", true);

        if (allAssocData) {
          setAllAssocs(allAssocData);
          if (allAssocData.length > 0) {
            setSelectedAssocId(allAssocData[0].id);
          }
        }

      } catch (err) {
        console.error("Erro ao carregar dados financeiros:", err);
      } finally {
        setLoadingMp(false);
      }
    };

    loadFinancialData();
  }, [user?.uid]);

  // Exchange authorization code for test tokens
  const handleExchangeCode = async (code: string, state: string | null) => {
    if (!user?.uid) return;
    setIsConnectingMp(true);
    try {
      const redirectUri = `${window.location.origin}/app/config/financeiro`;
      console.log("[MercadoPago OAuth] Exchanging code:", { code: `${code.slice(0, 8)}...`, state, redirectUri });

      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "exchange_oauth_code",
          code,
          state,
          redirect_uri: redirectUri,
        }
      });

      let errorMsg = error?.message;
      if (error && (error as any).context) {
        try {
          const errJson = await (error as any).context.json();
          errorMsg = errJson.message || errJson.details?.message || errJson.details?.error_description || errJson.error || errJson.raw_response || errorMsg;
        } catch {
          // Keep the original invoke error when the response body is unavailable.
        }
      } else if (data && !data.success) {
        errorMsg = data.message || data.error || JSON.stringify(data.details || data);
      }

      if (error || !data?.success) {
        console.error("[MercadoPago OAuth] Full rejection payload:", { data, error, errorMsg });
        throw new Error(errorMsg || "Falha na vinculação do Mercado Pago");
      }

      clearActivationStatusCache();
      showToast("Conta Mercado Pago vinculada com sucesso! ✓");
      setMpAccount({
        status: "CONNECTED",
        connected_at: new Date().toISOString(),
        mercado_pago_user_id: String(data.user_id || ""),
        ambiente: data.environment || "sandbox",
      });

      // Clear query params from browser URL without reloading
      window.history.replaceState({}, document.title, window.location.pathname);

      // Se o fluxo veio da Trilha de Ativação (ex.: /app/home), devolve o usuário à tela de origem
      try {
        const returnTo = sessionStorage.getItem(MP_RETURN_TO_STORAGE_KEY);
        if (returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") && returnTo !== "/app/config/financeiro") {
          sessionStorage.removeItem(MP_RETURN_TO_STORAGE_KEY);
          setTimeout(() => {
            navigate(returnTo, { replace: true });
          }, 900);
        } else {
          sessionStorage.removeItem(MP_RETURN_TO_STORAGE_KEY);
        }
      } catch {
        // ignore storage errors
      }
    } catch (err: any) {
      console.error("[MercadoPago OAuth] Erro na troca de código MP:", err);
      const errMsg = "Erro ao vincular conta: " + (err.message || err);
      setMpOAuthError(errMsg);
      showToast(errMsg);
    } finally {
      setIsConnectingMp(false);
    }
  };

  // Trigger OAuth redirect
  const handleConnectMercadoPago = async () => {
    const currentUserId = user?.uid || (await supabase.auth.getUser()).data.user?.id;
    if (!currentUserId) {
      console.warn("[MercadoPago OAuth] Usuário não autenticado.");
      showToast("Faça login para conectar sua conta.");
      return;
    }

    setIsConnectingMp(true);
    const redirectUri = `${window.location.origin}/app/config/financeiro`;

    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "get_oauth_url",
          redirect_uri: redirectUri,
        }
      });

      if (error || !data?.oauth_url) {
        throw new Error(data?.message || error?.message || "Não foi possível iniciar o OAuth do Mercado Pago.");
      }
      window.location.assign(data.oauth_url);
    } catch (err: any) {
      console.error("[MercadoPago OAuth] Falha ao iniciar vínculo:", err);
      showToast("Erro ao iniciar vínculo: " + (err.message || err));
      setIsConnectingMp(false);
    }
  };

  // Disconnect Mercado Pago
  const handleDisconnectMercadoPago = async () => {
    if (!user?.uid) return;
    const confirmed = window.confirm(
      "Deseja realmente desvincular sua conta do Mercado Pago? Os repasses automáticos de corridas serão pausados até nova conexão."
    );
    if (!confirmed) return;

    setIsConnectingMp(true);
    try {
      const { error } = await supabase
        .from("marketplace_accounts")
        .update({
          status: "REVOKED",
          disconnected_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq("user_id", user.uid);

      if (error) throw error;

      clearActivationStatusCache();
      setMpAccount(null);
      showToast("Conta do Mercado Pago desvinculada.");
    } catch (err: any) {
      console.error("Erro ao desvincular Mercado Pago:", err);
      showToast("Erro ao desvincular: " + (err.message || err));
    } finally {
      setIsConnectingMp(false);
    }
  };

  const handleRequestAssocChange = async () => {
    if (!user?.uid) return;
    try {
      const current = providerAssoc.find(a => a.service_type === selectedServiceType);
      const { error } = await supabase
        .from("association_change_requests")
        .insert({
          provider_id: user.uid,
          service_type: selectedServiceType,
          current_association_id: current?.association_id || null,
          requested_association_id: selectedAssocId,
          reason: changeReason,
          status: "pending"
        });

      if (error) throw error;
      showToast("Solicitação de troca enviada para moderação! ✓");
      setShowAssocModal(false);
      setChangeReason("");
    } catch (err: any) {
      console.error("Erro ao enviar solicitação de troca:", err);
      showToast("Erro ao enviar solicitação: " + (err.message || err));
    }
  };

  const removePix = (id: string) => {
    const newKeys = pixKeys.filter((k) => k.id !== id);
    setPixKeys(newKeys);
    localStorage.setItem("ubt_pix_keys_user", JSON.stringify(newKeys));
    showToast("Chave removida");
  };

  const removeCard = (id: string) => {
    const target = cards.find(c => c.id === id);
    const newCards = cards.filter((c) => c.id !== id);
    setCards(newCards);
    localStorage.setItem("ubt_cards_user", JSON.stringify(newCards));
    if (target) {
      localStorage.removeItem(`card_token_${target.final}`);
    }
    showToast("Cartão removido");
  };

  const handleAddPix = async () => {
    setPixError("");
    const trimmed = pixValor.trim();
    if (!trimmed) {
      setPixError("Informe a chave PIX antes de salvar.");
      return;
    }

    if (pixTipo === "CPF" && !isValidCPF(trimmed)) {
      setPixError("CPF inválido. Confira os 11 dígitos.");
      return;
    }
    if (pixTipo === "CNPJ" && !isValidCNPJ(trimmed)) {
      setPixError("CNPJ inválido. Confira os 14 dígitos.");
      return;
    }
    if (pixTipo === "E-mail" && !isValidEmail(trimmed)) {
      setPixError("E-mail inválido. Informe um endereço válido.");
      return;
    }
    if (pixTipo === "Telefone" && !isValidPixPhone(trimmed)) {
      setPixError("Telefone inválido. Informe DDD + número (10 ou 11 dígitos).");
      return;
    }
    if (pixTipo === "Chave Aleatória (EVP)" && !isValidEVP(trimmed)) {
      setPixError(
        "Chave Aleatória (EVP) inválida. Informe o código padrão BACEN (UUID de 36 caracteres ou 32 caracteres hexadecimais).",
      );
      return;
    }

    const tipoNormalized = mapPixLabelToDbTipo(pixTipo);
    const valueToSave = pixTipo === "Chave Aleatória (EVP)" ? trimmed.toLowerCase() : trimmed;

    setSavingPix(true);
    try {
      if (user?.uid) {
        const { data, error } = await supabase.rpc("salvar_chave_pix_usuario", {
          p_user_id: user.uid,
          p_chave_pix: valueToSave,
          p_tipo_chave_pix: tipoNormalized,
        });
        if (error) throw error;
        const liberados = Number(data?.repasses_liberados || 0);
        if (liberados > 0) {
          showToast(`Chave PIX salva e ${liberados} repasse(s) liberado(s)!`);
        } else {
          showToast("Chave PIX salva com sucesso! ✓");
        }
      } else {
        showToast("Chave adicionada!");
      }

      const withoutOldDb = pixKeys.filter((k) => k.id !== "db-pix" && k.valor !== valueToSave);
      const newKeys: PixKey[] = [{ id: "db-pix", tipo: pixTipo, valor: valueToSave }, ...withoutOldDb];
      setPixKeys(newKeys);
      localStorage.setItem("ubt_pix_keys_user", JSON.stringify(newKeys));
      setPixValor("");
      setPixError("");
      setShowPixModal(false);
    } catch (err: any) {
      const msg = err?.message || "Erro ao salvar chave PIX.";
      setPixError(msg);
      showToast("Erro ao salvar chave PIX: " + msg);
    } finally {
      setSavingPix(false);
    }
  };

  const handleAddCard = () => {
    if (!cardNumber || !cardHolder || !cardExpiry || !cardCvv || !cardCpfCnpj) {
      showToast("Preencha todos os campos!");
      return;
    }
    const cleanNum = cardNumber.replace(/\D/g, "");
    if (cleanNum.length < 15) {
      showToast("Número do cartão inválido!");
      return;
    }
    const cleanExpiry = cardExpiry.replace(/\D/g, "");
    if (cleanExpiry.length < 4) {
      showToast("Vencimento inválido!");
      return;
    }
    const final = cleanNum.slice(-4);
    const bandeira = detectCardBrand(cleanNum);
    const newCards = [...cards, { id: String(Date.now()), bandeira, final, vence: cardExpiry }];
    setCards(newCards);
    localStorage.setItem("ubt_cards_user", JSON.stringify(newCards));
    
    setShowCardModal(false);
    setCardNumber("");
    setCardHolder("");
    setCardExpiry("");
    setCardCvv("");
    setCardCpfCnpj("");
    showToast("Cartão salvo apenas como referência. Os dados serão solicitados no checkout seguro.");
  };

  const showPrestadorFinance =
    ["prestador", "cocoecia", "cocoecia-colaborador", "cocoecia-dirigentes", "admin"].includes(user.role) ||
    user.kycStatus === "approved" ||
    user.carroKycStatus === "approved" ||
    (() => {
      try {
        return (
          localStorage.getItem(`diarista_perfil_${user?.uid}`) === "1" ||
          localStorage.getItem(`amb_session_${user?.uid}`) === "1" ||
          !!localStorage.getItem("caminhaoId")
        );
      } catch {
        return false;
      }
    })();

  return (
    <div style={{ background: t.bg, minHeight: "100svh" }}>
      <div style={{ padding: "8px 24px 80px" }}>
        <PageHeader title="Financeiro" onBack={() => navigate("/app/config")} />

        {/* ---------------------------------------------------------------- */}
        {/* SEÇÃO MERCADO PAGO / RECEBIMENTOS                                */}
        {/* ---------------------------------------------------------------- */}
        {showPrestadorFinance && (
          <div style={{ marginBottom: 28 }}>
            <SectionHeader>RECEBIMENTOS & MERCADO PAGO</SectionHeader>

            {loadingMp ? (
              <div style={{ padding: 24, textAlign: "center", color: t.subtle, fontFamily: "DM Sans" }}>
                Verificando vinculação da conta...
              </div>
            ) : mpAccount?.status === "CONNECTED" ? (
              <SettingsGroup>
                <div style={{ padding: "18px 20px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        background: "rgba(13,184,126,0.15)",
                        border: "1px solid rgba(13,184,126,0.30)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <CheckCircle2 size={22} color="#0DB87E" />
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                        <span style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: t.text }}>
                          Mercado Pago Conectado
                        </span>
                        <span
                          style={{
                            fontFamily: "DM Sans",
                            fontSize: 10,
                            fontWeight: 700,
                            color: "#0DB87E",
                            background: "rgba(13,184,126,0.12)",
                            padding: "2px 8px",
                            borderRadius: 999,
                            textTransform: "uppercase",
                          }}
                        >
                          {mpAccount.ambiente === "production" ? "Ativo (Produção)" : "Ativo (Homologação)"}
                        </span>
                      </div>
                      <p style={{ fontFamily: "DM Sans", fontSize: 12, color: t.subtle, margin: 0 }}>
                        {mpAccount.mercado_pago_user_id
                          ? `ID Vendedor: ${mpAccount.mercado_pago_user_id}`
                          : "Sua conta está pronta para receber o split de 90% das corridas."}
                      </p>
                    </div>
                  </div>

                  <div
                    style={{
                      marginTop: 14,
                      paddingTop: 14,
                      borderTop: `1px solid ${t.border}`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <span style={{ fontFamily: "DM Sans", fontSize: 12, color: t.muted }}>
                      Conectado em: {mpAccount.connected_at ? new Date(mpAccount.connected_at).toLocaleDateString("pt-BR") : "Recente"}
                    </span>
                    <button
                      type="button"
                      onClick={handleDisconnectMercadoPago}
                      disabled={isConnectingMp}
                      style={{
                        background: "transparent",
                        border: "none",
                        color: "rgba(232,64,64,0.85)",
                        fontFamily: "DM Sans",
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "4px 8px",
                      }}
                    >
                      <Unlink size={13} />
                      Desvincular
                    </button>
                  </div>
                </div>
              </SettingsGroup>
            ) : (
              <div
                style={{
                  background: "rgba(13,184,126,0.04)",
                  border: "1px solid rgba(13,184,126,0.20)",
                  borderRadius: 16,
                  padding: 20,
                  display: "flex",
                  flexDirection: "column",
                  gap: 14,
                }}
              >
                <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 10,
                      background: "rgba(13,184,126,0.12)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <CreditCard size={20} color="#0DB87E" />
                  </div>
                  <div>
                    <h3 style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: t.text, margin: "0 0 4px 0" }}>
                      Receba seus pagamentos na hora
                    </h3>
                    <p style={{ fontFamily: "DM Sans", fontSize: 13, color: t.subtle, margin: 0, lineHeight: 1.4 }}>
                      Vincule sua conta do Mercado Pago para receber automaticamente o valor de 90% das corridas e serviços direto no seu saldo.
                    </p>
                    <p
                      style={{
                        fontFamily: "DM Sans",
                        fontSize: 11.5,
                        color: "#FBBF24",
                        margin: "8px 0 0 0",
                        lineHeight: 1.4,
                      }}
                    >
                      ⚠️ Conecte sua conta pessoal ou comercial do Mercado Pago (não pode ser a mesma conta administradora da UBT).
                    </p>
                  </div>
                </div>

                {mpOAuthError && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 10,
                      background: "rgba(232,64,64,0.10)",
                      border: "1px solid rgba(232,64,64,0.35)",
                      color: "#FCA5A5",
                      fontFamily: "DM Sans",
                      fontSize: 12,
                      lineHeight: 1.4,
                    }}
                  >
                    {mpOAuthError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowMpConnectModal(true)}
                  disabled={isConnectingMp}
                  style={{
                    width: "100%",
                    padding: "14px",
                    borderRadius: 12,
                    background: "#0DB87E",
                    color: "#FFF",
                    border: "none",
                    fontFamily: "DM Sans",
                    fontSize: 15,
                    fontWeight: 700,
                    cursor: isConnectingMp ? "not-allowed" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    boxShadow: "0 4px 14px rgba(13,184,126,0.30)",
                    opacity: isConnectingMp ? 0.7 : 1,
                  }}
                >
                  {isConnectingMp ? (
                    <>
                      <RefreshCw size={18} className="animate-spin" />
                      Iniciando conexão...
                    </>
                  ) : (
                    <>
                      <ExternalLink size={18} />
                      Conectar Mercado Pago
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* ---------------------------------------------------------------- */}
        {/* CHAVES PIX                                                       */}
        {/* ---------------------------------------------------------------- */}
        <SectionHeader>CHAVES PIX</SectionHeader>
        {pixKeys.map((key) => (
          <SettingsGroup key={key.id}>
            <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "16px 20px" }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  background: "rgba(13,184,126,0.12)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Key size={20} color="#0DB87E" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <span
                  style={{
                    fontFamily: "DM Sans",
                    fontSize: 10,
                    fontWeight: 600,
                    color: "#0DB87E",
                    background: "rgba(13,184,126,0.10)",
                    padding: "2px 8px",
                    borderRadius: 999,
                    display: "inline-block",
                    marginBottom: 4,
                  }}
                >
                  {key.tipo}
                </span>
                <p
                  style={{
                    fontFamily: "DM Sans",
                    fontSize: 14,
                    fontWeight: 500,
                    color: t.text,
                    margin: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {key.valor}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removePix(key.id)}
                style={{ background: "none", border: "none", cursor: "pointer", padding: 8 }}
              >
                <Trash2 size={16} color="rgba(232,64,64,0.70)" />
              </button>
            </div>
          </SettingsGroup>
        ))}

        <button
          type="button"
          onClick={() => setShowPixModal(true)}
          style={{
            width: "100%",
            border: "1.5px dashed rgba(13,184,126,0.40)",
            borderRadius: 14,
            padding: 14,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            background: "transparent",
            cursor: "pointer",
          }}
        >
          <Plus size={18} color="#0DB87E" />
          <span style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 500, color: "#0DB87E" }}>
            Adicionar chave Pix
          </span>
        </button>

        {/* ---------------------------------------------------------------- */}
        {/* CARTÕES DE CRÉDITO                                               */}
        {/* ---------------------------------------------------------------- */}
        <div style={{ marginTop: 24 }}>
          <SectionHeader>CARTÕES DE CRÉDITO</SectionHeader>
        </div>
        {cards.map((card) => (
          <SettingsGroup key={card.id}>
            <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "16px 20px" }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  background: "rgba(13,184,126,0.12)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <CreditCard size={20} color="#0DB87E" />
              </div>
              <div style={{ flex: 1 }}>
                <span
                  style={{
                    fontFamily: "DM Sans",
                    fontSize: 10,
                    fontWeight: 600,
                    color: "#0DB87E",
                    background: "rgba(13,184,126,0.10)",
                    padding: "2px 8px",
                    borderRadius: 999,
                    display: "inline-block",
                    marginBottom: 4,
                  }}
                >
                  {card.bandeira}
                </span>
                <p style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 500, color: t.text, margin: 0 }}>
                  •••• {card.final} · vence {card.vence}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removeCard(card.id)}
                style={{ background: "none", border: "none", cursor: "pointer", padding: 8 }}
              >
                <Trash2 size={16} color="rgba(232,64,64,0.70)" />
              </button>
            </div>
          </SettingsGroup>
        ))}

        <button
          type="button"
          onClick={() => setShowCardModal(true)}
          style={{
            width: "100%",
            border: "1.5px dashed rgba(13,184,126,0.40)",
            borderRadius: 14,
            padding: 14,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            background: "transparent",
            cursor: "pointer",
          }}
        >
          <Plus size={18} color="#0DB87E" />
          <span style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 500, color: "#0DB87E" }}>
            Adicionar cartão
          </span>
        </button>

        {/* ---------------------------------------------------------------- */}
        {/* ASSOCIAÇÃO DE MORADORES                                          */}
        {/* ---------------------------------------------------------------- */}
        {showPrestadorFinance && (
          <>
            <div style={{ marginTop: 24 }}>
              <SectionHeader>ASSOCIAÇÃO DE MORADORES</SectionHeader>
            </div>
            <div
              style={{
                background: "rgba(43,110,232,0.06)",
                border: "1px solid rgba(43,110,232,0.15)",
                borderRadius: 12,
                padding: 14,
                display: "flex",
                gap: 10,
                marginBottom: 16,
              }}
            >
              <Users size={16} color="#2B6EE8" style={{ flexShrink: 0, marginTop: 2 }} />
              <p style={{ fontFamily: "DM Sans", fontSize: 13, color: t.subtle, margin: 0 }}>
                Vincule-se à associação de moradores do seu bairro para destinar a sua contribuição comunitária.
              </p>
            </div>

            {providerAssoc.length === 0 ? (
              <div style={{ padding: "16px 20px", background: t.surface, borderRadius: 12, textAlign: "center", color: t.muted, fontFamily: "DM Sans", fontSize: 14, border: `1px solid ${t.border}` }}>
                Nenhuma associação vinculada.
              </div>
            ) : (
              providerAssoc.map((pa) => (
                <SettingsGroup key={pa.service_type}>
                  <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "16px 20px" }}>
                    <div
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 10,
                        background: "rgba(43,110,232,0.12)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Users size={20} color="#2B6EE8" />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span
                        style={{
                          fontFamily: "DM Sans",
                          fontSize: 10,
                          fontWeight: 600,
                          color: "#2B6EE8",
                          background: "rgba(43,110,232,0.10)",
                          padding: "2px 8px",
                          borderRadius: 999,
                          display: "inline-block",
                          marginBottom: 4,
                          textTransform: "uppercase"
                        }}
                      >
                        {pa.service_type}
                      </span>
                      <p style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 500, color: t.text, margin: 0 }}>
                        {pa.associations?.name || "Associação Vinculada"}
                      </p>
                    </div>
                  </div>
                </SettingsGroup>
              ))
            )}

            <button
              type="button"
              onClick={() => {
                if (allAssocs.length > 0) {
                  setSelectedAssocId(allAssocs[0].id);
                }
                setShowAssocModal(true);
              }}
              style={{
                width: "100%",
                border: "1.5px dashed rgba(43,110,232,0.40)",
                borderRadius: 14,
                padding: 14,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 10,
                background: "transparent",
                cursor: "pointer",
                marginTop: 12
              }}
            >
              <Plus size={18} color="#2B6EE8" />
              <span style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 500, color: "#2B6EE8" }}>
                Solicitar Troca / Vínculo de Associação
              </span>
            </button>
          </>
        )}
      </div>

      <BottomSheet
        open={showPixModal}
        onClose={() => {
          setShowPixModal(false);
          setPixError("");
        }}
      >
        <div className="bg-[#09090B] text-zinc-50 rounded-2xl p-4 -m-2 border border-zinc-800">
          <h2 className="font-display text-lg font-extrabold text-zinc-50 m-0">
            Nova Chave PIX
          </h2>
          <p className="text-xs text-zinc-400 mt-1 mb-0">
            Escolha o tipo de chave para receber seus repasses automaticamente.
          </p>

          <div className="flex gap-2 mt-4 flex-wrap">
            {(["CPF", "CNPJ", "E-mail", "Telefone", "Chave Aleatória (EVP)"] as const).map((tipo) => {
              const selected = pixTipo === tipo;
              return (
                <button
                  key={tipo}
                  type="button"
                  onClick={() => {
                    setPixTipo(tipo);
                    setPixValor("");
                    setPixError("");
                  }}
                  className={`rounded-full px-3.5 py-2 text-xs font-semibold border transition-all cursor-pointer ${
                    selected
                      ? "bg-[#00E676] text-zinc-950 border-[#00E676] font-bold shadow-[0_0_14px_rgba(0,230,118,0.25)]"
                      : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                  }`}
                >
                  {tipo}
                </button>
              );
            })}
          </div>

          <div className="mt-4">
            <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
              {pixTipo}
            </label>
            <input
              type={pixTipo === "E-mail" ? "email" : "text"}
              value={pixValor}
              maxLength={
                pixTipo === "CPF"
                  ? 14
                  : pixTipo === "CNPJ"
                    ? 18
                    : pixTipo === "Telefone"
                      ? 15
                      : pixTipo === "Chave Aleatória (EVP)"
                        ? 36
                        : 80
              }
              onChange={(e) => {
                const v = e.target.value;
                setPixError("");
                if (pixTipo === "CPF") setPixValor(maskCPF(v));
                else if (pixTipo === "CNPJ") setPixValor(maskCNPJ(v));
                else if (pixTipo === "Telefone") setPixValor(maskPhone(v));
                else if (pixTipo === "Chave Aleatória (EVP)") setPixValor(maskEVP(v));
                else setPixValor(v.trim());
              }}
              placeholder={
                pixTipo === "CPF"
                  ? "000.000.000-00"
                  : pixTipo === "CNPJ"
                    ? "00.000.000/0000-00"
                    : pixTipo === "Telefone"
                      ? "(12) 99999-9999"
                      : pixTipo === "Chave Aleatória (EVP)"
                        ? "00000000-0000-0000-0000-000000000000"
                        : "voce@exemplo.com"
              }
              className={`w-full bg-[#121215] border border-zinc-800 focus:border-[#00E676] rounded-xl px-3.5 py-3 text-zinc-50 text-sm outline-none placeholder:text-zinc-500 ${
                pixTipo === "E-mail" ? "font-sans" : "font-mono"
              }`}
            />
            {pixTipo === "Chave Aleatória (EVP)" && (
              <p className="text-[11px] text-zinc-500 mt-1.5 mb-0">
                Aceita o código EVP padrão BACEN (UUID de 36 caracteres ou 32 caracteres hexadecimais).
              </p>
            )}
          </div>

          {pixError && (
            <div className="mt-3 p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-300">
              {pixError}
            </div>
          )}

          <button
            type="button"
            disabled={savingPix}
            onClick={() => void handleAddPix()}
            className="w-full py-3.5 rounded-xl bg-[#00E676] hover:bg-[#10B981] text-zinc-950 font-display font-extrabold text-sm uppercase tracking-wider mt-5 transition-colors cursor-pointer disabled:opacity-50"
          >
            {savingPix ? "Salvando..." : "Salvar Chave PIX"}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowPixModal(false);
              setPixError("");
            }}
            className="w-full py-3 rounded-xl bg-transparent border border-zinc-800 hover:bg-zinc-900 text-zinc-300 text-sm font-medium mt-2.5 transition-colors cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      </BottomSheet>

      <BottomSheet open={showCardModal} onClose={() => setShowCardModal(false)}>
        <h2 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: t.text, margin: 0 }}>
          Novo Cartão de Crédito
        </h2>
        <p style={{ fontFamily: "DM Sans", fontSize: 12, color: t.subtle, marginTop: 4, marginBottom: 16 }}>
          Preencha os dados do cartão para gerar o token criptografado via Mercado Pago.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <label style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 500, color: t.subtle, display: "block", marginBottom: 6 }}>
              Número do Cartão
            </label>
            <div style={{ position: "relative" }}>
              <input
                type="text"
                value={cardNumber}
                onChange={(e) => setCardNumber(maskCardNumber(e.target.value))}
                placeholder="4000 1234 5678 9010"
                inputMode="numeric"
                style={{
                  width: "100%",
                  background: t.inputBg,
                  border: `1px solid ${t.inputBdr}`,
                  borderRadius: 12,
                  padding: "12px 14px",
                  paddingRight: 80,
                  color: t.text,
                  fontFamily: "DM Sans",
                  fontSize: 15,
                  outline: "none",
                }}
              />
              <span style={{
                position: "absolute",
                right: 14,
                top: 13,
                fontSize: 12,
                fontWeight: 600,
                color: "#0DB87E",
                background: "rgba(13,184,126,0.1)",
                padding: "2px 6px",
                borderRadius: 4
              }}>
                {cardNumber.replace(/\D/g, "").length >= 2 ? detectCardBrand(cardNumber) : "Cartão"}
              </span>
            </div>
          </div>

          <div>
            <label style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 500, color: t.subtle, display: "block", marginBottom: 6 }}>
              Nome Impresso no Cartão
            </label>
            <input
              type="text"
              value={cardHolder}
              onChange={(e) => setCardHolder(e.target.value.toUpperCase())}
              placeholder="F S ANTANDER"
              style={{
                width: "100%",
                background: t.inputBg,
                border: `1px solid ${t.inputBdr}`,
                borderRadius: 12,
                padding: "12px 14px",
                color: t.text,
                fontFamily: "DM Sans",
                fontSize: 15,
                outline: "none",
              }}
            />
          </div>

          <div style={{ display: "flex", gap: 14 }}>
            <div style={{ flex: 1 }}>
              <label style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 500, color: t.subtle, display: "block", marginBottom: 6 }}>
                Vencimento
              </label>
              <input
                type="text"
                value={cardExpiry}
                onChange={(e) => setCardExpiry(maskExpiry(e.target.value))}
                placeholder="MM/AA"
                inputMode="numeric"
                style={{
                  width: "100%",
                  background: t.inputBg,
                  border: `1px solid ${t.inputBdr}`,
                  borderRadius: 12,
                  padding: "12px 14px",
                  color: t.text,
                  fontFamily: "DM Sans",
                  fontSize: 15,
                  outline: "none",
                }}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 500, color: t.subtle, display: "block", marginBottom: 6 }}>
                Código (CVV)
              </label>
              <input
                type="text"
                value={cardCvv}
                onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="123"
                inputMode="numeric"
                style={{
                  width: "100%",
                  background: t.inputBg,
                  border: `1px solid ${t.inputBdr}`,
                  borderRadius: 12,
                  padding: "12px 14px",
                  color: t.text,
                  fontFamily: "DM Sans",
                  fontSize: 15,
                  outline: "none",
                }}
              />
            </div>
          </div>

          <div>
            <label style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 500, color: t.subtle, display: "block", marginBottom: 6 }}>
              CPF/CNPJ do Titular
            </label>
            <input
              type="text"
              value={cardCpfCnpj}
              onChange={(e) => {
                const v = e.target.value;
                if (v.replace(/\D/g, "").length <= 11) {
                  setCardCpfCnpj(maskCPF(v));
                } else {
                  setCardCpfCnpj(maskCNPJ(v));
                }
              }}
              placeholder="000.000.000-00"
              inputMode="numeric"
              style={{
                width: "100%",
                background: t.inputBg,
                border: `1px solid ${t.inputBdr}`,
                borderRadius: 12,
                padding: "12px 14px",
                color: t.text,
                fontFamily: "DM Sans",
                fontSize: 15,
                outline: "none",
              }}
            />
          </div>
        </div>

        <div style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          background: "rgba(13,184,126,0.06)",
          border: "1px solid rgba(13,184,126,0.15)",
          borderRadius: 12,
          padding: 12,
          marginTop: 18
        }}>
          <Shield size={16} color="#0DB87E" style={{ flexShrink: 0 }} />
          <p style={{ fontFamily: "DM Sans", fontSize: 11, color: t.subtle, margin: 0 }}>
            Seus dados são protegidos e tokenizados diretamente pelo Mercado Pago.
          </p>
        </div>

        <button
          type="button"
          onClick={handleAddCard}
          style={{
            width: "100%",
            padding: "14px",
            borderRadius: 12,
            background: "#0DB87E",
            color: "#FFF",
            border: "none",
            fontFamily: "DM Sans",
            fontSize: 15,
            fontWeight: 600,
            cursor: "pointer",
            marginTop: 20,
          }}
        >
          Salvar Cartão Seguro
        </button>
        <button
          type="button"
          onClick={() => setShowCardModal(false)}
          style={{
            width: "100%",
            padding: "14px",
            borderRadius: 12,
            background: "transparent",
            color: t.text,
            border: `1px solid ${t.border}`,
            fontFamily: "DM Sans",
            fontSize: 15,
            fontWeight: 500,
            cursor: "pointer",
            marginTop: 12,
          }}
        >
          Cancelar
        </button>
      </BottomSheet>

      {/* ASSOCIATION CHANGE REQUEST SHEET */}
      <BottomSheet open={showAssocModal} onClose={() => setShowAssocModal(false)}>
        <h2 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: t.text, margin: 0 }}>
          Solicitar Troca de Associação
        </h2>
        <p style={{ fontFamily: "DM Sans", fontSize: 13, color: t.subtle, marginTop: 10, lineHeight: 1.5 }}>
          Selecione a nova associação de moradores à qual deseja se vincular e informe o motivo. Sua solicitação passará por aprovação administrativa.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 16 }}>
          <label style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: t.text }}>Modalidade de Serviço</label>
          <select
            value={selectedServiceType}
            onChange={(e) => setSelectedServiceType(e.target.value)}
            style={{
              fontFamily: "DM Sans",
              fontSize: 14,
              color: t.text,
              background: t.surface,
              border: `1px solid ${t.border}`,
              borderRadius: 8,
              padding: "10px",
              outline: "none",
            }}
          >
            <option value="mototaxi">Mototáxi</option>
            <option value="carro">Carros</option>
            <option value="diarista">Diarista</option>
            <option value="cocoecia">Coco&Cia</option>
            <option value="ambulante">Ambulante</option>
          </select>

          <label style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: t.text }}>Associação Destino</label>
          <select
            value={selectedAssocId}
            onChange={(e) => setSelectedAssocId(e.target.value)}
            style={{
              fontFamily: "DM Sans",
              fontSize: 14,
              color: t.text,
              background: t.surface,
              border: `1px solid ${t.border}`,
              borderRadius: 8,
              padding: "10px",
              outline: "none",
            }}
          >
            {allAssocs.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>

          <label style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: t.text }}>Justificativa</label>
          <textarea
            placeholder="Informe o motivo da troca..."
            value={changeReason}
            onChange={(e) => setChangeReason(e.target.value)}
            rows={3}
            style={{
              fontFamily: "DM Sans",
              fontSize: 14,
              color: t.text,
              background: t.surface,
              border: `1px solid ${t.border}`,
              borderRadius: 8,
              padding: "10px",
              outline: "none",
              resize: "none"
            }}
          />
        </div>

        <button
          type="button"
          onClick={handleRequestAssocChange}
          disabled={!selectedAssocId || !changeReason.trim()}
          style={{
            width: "100%",
            padding: "14px",
            borderRadius: 12,
            background: "#2B6EE8",
            color: "#FFF",
            border: "none",
            fontFamily: "DM Sans",
            fontSize: 15,
            fontWeight: 600,
            cursor: (!selectedAssocId || !changeReason.trim()) ? "not-allowed" : "pointer",
            opacity: (!selectedAssocId || !changeReason.trim()) ? 0.5 : 1,
            marginTop: 24,
          }}
        >
          Enviar Solicitação
        </button>
        <button
          type="button"
          onClick={() => {
            setShowAssocModal(false);
            setChangeReason("");
          }}
          style={{
            width: "100%",
            padding: "14px",
            borderRadius: 12,
            background: "transparent",
            color: t.text,
            border: `1px solid ${t.border}`,
            fontFamily: "DM Sans",
            fontSize: 15,
            fontWeight: 500,
            cursor: "pointer",
            marginTop: 12,
            marginBottom: 10,
          }}
        >
          Cancelar
        </button>
      </BottomSheet>

      <MercadoPagoConnectModal
        isOpen={showMpConnectModal}
        onClose={() => setShowMpConnectModal(false)}
        returnTo="/app/config/financeiro"
      />

      <Toast message={toast.msg} visible={toast.visible} />
    </div>
  );
};

export default ConfigFinanceiroPage;
