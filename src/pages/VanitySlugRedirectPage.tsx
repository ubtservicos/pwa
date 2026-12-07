import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { Loader2, Link2Off, UserPlus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import NotFound from "@/pages/NotFound";
import {
  isValidVanitySlugFormat,
  PENDING_REF_STORAGE_KEY,
  type ReferralSlugDetails,
} from "@/lib/referralLink";

type ResolveState =
  | { status: "loading" }
  | { status: "redirect"; canonicalSlug: string }
  | { status: "disabled"; canonicalSlug: string | null }
  | { status: "not_found" };

export default function VanitySlugRedirectPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();

  const rawClean = String(slug || "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase();
  const formatValid = isValidVanitySlugFormat(rawClean);

  const [state, setState] = useState<ResolveState>(() =>
    formatValid ? { status: "loading" } : { status: "not_found" },
  );

  useEffect(() => {
    if (!formatValid) {
      setState({ status: "not_found" });
      return;
    }

    let active = true;
    setState({ status: "loading" });

    const resolveSlug = async () => {
      try {
        // 1. Tenta resolver slug de fundador (usuarios / coco_config / waitlist)
        const { data, error } = await (supabase as any).rpc(
          "resolve_referral_slug_details",
          { p_slug: rawClean },
        );

        if (!active) return;

        if (!error && data && typeof data === "object") {
          const details = data as ReferralSlugDetails;
          if (details.found) {
            if (!details.allowed) {
              try {
                sessionStorage.removeItem(PENDING_REF_STORAGE_KEY);
              } catch {
                // ignore storage errors
              }
              setState({ status: "disabled", canonicalSlug: details.canonical_slug });
              return;
            }

            const canonical = String(details.canonical_slug || rawClean).trim();
            try {
              sessionStorage.setItem(PENDING_REF_STORAGE_KEY, canonical);
            } catch {
              // ignore storage errors
            }
            setState({ status: "redirect", canonicalSlug: canonical });
            return;
          }
        }

        // 2. Fallback: tenta resolver codigo_apadrinhamento de Estabelecimento (PJ)
        const { data: estabData, error: estabErr } = await (supabase as any).rpc(
          "resolve_establishment_referral_code",
          { p_code: rawClean },
        );

        if (!active) return;

        if (
          !estabErr &&
          estabData &&
          typeof estabData === "object" &&
          estabData.found &&
          estabData.codigo_apadrinhamento
        ) {
          const canonicalEstab = String(estabData.codigo_apadrinhamento).trim();
          try {
            sessionStorage.setItem(PENDING_REF_STORAGE_KEY, canonicalEstab);
          } catch {
            // ignore storage errors
          }
          setState({ status: "redirect", canonicalSlug: canonicalEstab });
          return;
        }

        setState({ status: "not_found" });
      } catch {
        if (active) setState({ status: "not_found" });
      }
    };

    void resolveSlug();
    return () => {
      active = false;
    };
  }, [rawClean, formatValid]);

  if (state.status === "loading") {
    return (
      <div className="min-h-[100svh] bg-[#09090B] text-zinc-100 flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="w-8 h-8 text-[#00E676] animate-spin" />
        <p className="text-sm text-zinc-400 font-sans">
          Validando link de apadrinhamento...
        </p>
      </div>
    );
  }

  if (state.status === "redirect") {
    return (
      <Navigate
        to={`/?ref=${encodeURIComponent(state.canonicalSlug)}`}
        replace
      />
    );
  }

  if (state.status === "disabled") {
    return (
      <div className="min-h-[100svh] bg-[#09090B] text-zinc-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-[#121215] border border-zinc-800 p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
            <Link2Off className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-zinc-50 m-0">
            Link de indicação temporariamente desativado
          </h1>
          <p className="text-sm text-zinc-400 font-sans m-0 leading-relaxed">
            O link de apadrinhamento{" "}
            {state.canonicalSlug ? (
              <span className="font-mono text-zinc-200">@{state.canonicalSlug}</span>
            ) : (
              "informado"
            )}{" "}
            está desativado no momento. Você pode criar sua conta normalmente na UBT.
          </p>
          <button
            type="button"
            onClick={() => navigate("/cadastro", { replace: true })}
            className="w-full h-12 rounded-full bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer border-none"
          >
            <UserPlus className="w-4 h-4" />
            Criar conta normalmente
          </button>
        </div>
      </div>
    );
  }

  return <NotFound />;
}
