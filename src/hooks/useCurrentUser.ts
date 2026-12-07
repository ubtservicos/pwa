import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { RealUser, RealUserRole } from "@/types/database.types";
import { normalizeGenero } from "@/lib/genderRules";
import { cleanNonPlaceholderName } from "@/hooks/useCanonicalUserPrefill";

export const useCurrentUser = (): RealUser => {
  const [user, setUser] = useState<RealUser>({
    uid: "",
    name: "Visitante",
    role: "tomador",
    isLoading: true, // Inicia como true para sinalizar carregamento assíncrono
  });

  useEffect(() => {
    let active = true;

    const loadProfile = async (authUser: any) => {
      if (!authUser) {
        if (active) {
          setUser((prev) => ({ ...prev, isLoading: false }));
        }
        return;
      }
      try {
        let dbUser: any = null;
        let mototaxiData: any = null;
        let carroData: any = null;
        let ambulanteData: any = null;
        let diaristaData: any = null;
        let resolvedUid: string = authUser.id;

        // 1. Prefer SECURITY DEFINER RPCs that support both standard and legacy accounts (auth.uid != usuarios.id)
        const [
          { data: rpcProfile, error: rpcErr },
          { data: carroRpcProfile, error: carroRpcErr },
          ambulanteRpcRes,
          diaristaRpcRes,
        ] = await Promise.all([
          supabase.rpc("get_my_mototaxi_profile"),
          supabase.rpc("get_my_carro_profile"),
          Promise.resolve(supabase.rpc("get_my_ambulante_profile")).catch(() => ({
            data: null,
            error: { message: "rpc_unavailable" },
          })),
          Promise.resolve(supabase.rpc("get_my_diarista_profile")).catch(() => ({
            data: null,
            error: { message: "rpc_unavailable" },
          })),
        ]);

        if (!rpcErr && rpcProfile && (rpcProfile as any).ok) {
          const payload = rpcProfile as any;
          dbUser = payload.usuario || null;
          mototaxiData = payload.mototaxi || null;
          if (payload.usuario_id) {
            resolvedUid = payload.usuario_id;
          }
        } else {
          // Fallback to direct queries
          const { data: uData } = await supabase
            .from("usuarios")
            .select("id, role, nome, status, under_review, referral_code, referral_link_enabled")
            .eq("id", authUser.id)
            .maybeSingle();
          dbUser = uData;
          if (uData?.id) resolvedUid = uData.id;

          const { data: mData } = await supabase
            .from("prestador_mototaxi")
            .select("kyc_status, modalidade, plate, cpf, gender, atender_somente_mulheres")
            .eq("user_id", resolvedUid)
            .maybeSingle();
          mototaxiData = mData;
        }

        if (!carroRpcErr && carroRpcProfile && typeof carroRpcProfile === "object") {
          carroData = (carroRpcProfile as any).record ?? carroRpcProfile;
        } else {
          const { data: cData } = await supabase
            .from("prestador_carro")
            .select("kyc_status, modalidade, plate, cpf, gender, atender_somente_mulheres")
            .eq("user_id", resolvedUid)
            .maybeSingle();
          carroData = cData;
        }

        const ambRpcErr = (ambulanteRpcRes as any)?.error;
        const ambRpcData = (ambulanteRpcRes as any)?.data;
        if (!ambRpcErr && ambRpcData && typeof ambRpcData === "object") {
          ambulanteData = (ambRpcData as any).record ?? ambRpcData;
        } else {
          try {
            const { data: aData } = await supabase
              .from("prestador_ambulante")
              .select("kyc_status, delivery_fee, cpf")
              .eq("user_id", resolvedUid)
              .maybeSingle();
            ambulanteData = aData;
          } catch {
            ambulanteData = null;
          }
        }

        const diaRpcErr = (diaristaRpcRes as any)?.error;
        const diaRpcData = (diaristaRpcRes as any)?.data;
        if (!diaRpcErr && diaRpcData && typeof diaRpcData === "object") {
          diaristaData = (diaRpcData as any).record ?? diaRpcData;
        } else {
          try {
            const { data: dData } = await supabase
              .from("diarista_perfis")
              .select("kyc_status, cpf, sexo, gender, is_online")
              .eq("user_id", resolvedUid)
              .maybeSingle();
            diaristaData = dData;
          } catch {
            diaristaData = null;
          }
        }

        if (!active) return;

        // Fetch referral_code and referral_link_enabled if not returned by get_my_mototaxi_profile
        let resolvedReferralCode: string | null = dbUser?.referral_code ?? null;
        let resolvedReferralLinkEnabled: boolean = dbUser?.referral_link_enabled !== false;
        if (dbUser && (dbUser.referral_link_enabled === undefined || dbUser.referral_code === undefined)) {
          try {
            const { data: refRow } = await supabase
              .from("usuarios")
              .select("referral_code, referral_link_enabled")
              .eq("id", resolvedUid)
              .maybeSingle();
            if (refRow) {
              if (refRow.referral_code !== undefined) resolvedReferralCode = refRow.referral_code;
              if (typeof refRow.referral_link_enabled === "boolean") {
                resolvedReferralLinkEnabled = refRow.referral_link_enabled;
              }
            }
          } catch {
            // Keep safe defaults
          }
        }

        // Read status map from localStorage
        const savedStatuses = localStorage.getItem("ubt_users_status");
        let userStatus: string = dbUser?.status || "active";
        if (savedStatuses) {
          try {
            const parsed = JSON.parse(savedStatuses);
            if (parsed[resolvedUid] || parsed[authUser.id]) {
              userStatus = parsed[resolvedUid] || parsed[authUser.id];
            }
          } catch (e) {
            console.error(e);
          }
        }

        // Accurately resolve KYC status strictly from each vertical SSOT
        const resolvedKycStatus: "approved" | "pending" | "none" | "rejected" =
          mototaxiData?.kyc_status ? (mototaxiData.kyc_status as any) : "none";
        const resolvedCarroKycStatus: "approved" | "pending" | "none" | "rejected" =
          carroData?.kyc_status ? (carroData.kyc_status as any) : "none";
        const resolvedAmbulanteKycStatus: "approved" | "pending" | "none" | "rejected" =
          ambulanteData?.kyc_status ? (ambulanteData.kyc_status as any) : "none";
        const resolvedDiaristaKycStatus: "approved" | "pending" | "none" | "rejected" =
          diaristaData?.kyc_status ? (diaristaData.kyc_status as any) : "none";

        // Busca profiles.name e profiles.genero como SSOT do usuário (com fallback seguro)
        let profileGenero: string | null = null;
        let profileName: string | null = null;
        try {
          const { data: profRow } = await supabase
            .from("profiles")
            .select("name, genero")
            .eq("id", resolvedUid)
            .maybeSingle();
          if (profRow?.genero) {
            profileGenero = profRow.genero;
          }
          if (profRow?.name) {
            profileName = profRow.name;
          }
        } catch {
          profileGenero = null;
          profileName = null;
        }

        const resolvedGenero = normalizeGenero(
          profileGenero ||
            mototaxiData?.gender ||
            carroData?.gender ||
            diaristaData?.sexo ||
            diaristaData?.gender ||
            authUser.user_metadata?.genero ||
            authUser.user_metadata?.sexo ||
            null,
        );

        const resolvedName =
          cleanNonPlaceholderName(dbUser?.nome) ||
          cleanNonPlaceholderName(profileName) ||
          cleanNonPlaceholderName(authUser.user_metadata?.full_name) ||
          cleanNonPlaceholderName(authUser.user_metadata?.nome) ||
          cleanNonPlaceholderName(authUser.user_metadata?.name) ||
          authUser.email?.split("@")[0] ||
          "Usuário";

        setUser({
          uid: resolvedUid,
          name: resolvedName,
          email: authUser.email,
          role: authUser.email === "ubt.servicos@gmail.com" ? "admin" : ((dbUser?.role as RealUserRole) || "tomador"),
          kycStatus: resolvedKycStatus,
          motoAtenderSomenteMulheres: Boolean(mototaxiData?.atender_somente_mulheres),
          carroKycStatus: resolvedCarroKycStatus,
          carroAtenderSomenteMulheres: Boolean(carroData?.atender_somente_mulheres),
          ambulanteKycStatus: resolvedAmbulanteKycStatus,
          ambulanteDeliveryFee: Number(ambulanteData?.delivery_fee ?? 0) || 0,
          ambulanteActive: resolvedAmbulanteKycStatus === "approved",
          diaristaKycStatus: resolvedDiaristaKycStatus,
          diaristaActive: resolvedDiaristaKycStatus === "approved",
          modalidade: mototaxiData?.modalidade || null,
          plate: mototaxiData?.plate || null,
          carroModalidade: carroData?.modalidade || null,
          carroPlate: carroData?.plate || null,
          cpf: mototaxiData?.cpf || carroData?.cpf || ambulanteData?.cpf || diaristaData?.cpf || dbUser?.cpf || authUser.user_metadata?.cpf || null,
          sexo: resolvedGenero || mototaxiData?.gender || carroData?.gender || diaristaData?.sexo || diaristaData?.gender || authUser.user_metadata?.sexo || null,
          genero: resolvedGenero,
          status: userStatus,
          mototaxiActive: authUser.user_metadata?.mototaxi_active !== false,
          carroActive: authUser.user_metadata?.carro_active !== false,
          referralCode: resolvedReferralCode,
          referralLinkEnabled: resolvedReferralLinkEnabled,
          isLoading: false, // Carregamento concluído com sucesso
        });
      } catch (err) {
        console.error("Erro ao carregar perfil do db:", err);
        if (active) {
          const fallbackName =
            cleanNonPlaceholderName(authUser?.user_metadata?.full_name) ||
            cleanNonPlaceholderName(authUser?.user_metadata?.nome) ||
            authUser?.email?.split("@")[0] ||
            "Usuário";
          setUser((prev) => ({
            ...prev,
            uid: prev.uid || authUser?.id || "",
            email: prev.email || authUser?.email,
            name: cleanNonPlaceholderName(prev.name) || fallbackName,
            isLoading: false,
          }));
        }
      }
    };

    const fetchSession = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user && active) {
          await loadProfile(session.user);
        } else {
          if (active) {
            setUser((prev) => ({ ...prev, isLoading: false }));
          }
        }
      } catch (err) {
        console.error("Erro em fetchSession:", err);
        if (active) {
          setUser((prev) => ({ ...prev, isLoading: false }));
        }
      }
    };
    
    fetchSession();

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user && active) {
        // Executar busca do db de forma assíncrona não-bloqueante na próxima microtask
        setTimeout(() => {
          if (active) {
            loadProfile(session.user);
          }
        }, 50);
      } else if (!session && active) {
        // Session expired or user signed out — redirect to login
        setUser({
          uid: "",
          name: "Visitante",
          role: "tomador",
          isLoading: false,
        });

        if (event === "SIGNED_OUT" || event === "TOKEN_REFRESHED") {
          // Only redirect if we're on a protected page (not already on login/landing)
          const path = window.location.pathname;
          if (path !== "/login" && path !== "/") {
            window.location.href = "/login";
          }
        }
      }
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  return user;
};

export const setCurrentUid = (uid: string) => {
  console.warn("setCurrentUid: mock function disabled");
};
