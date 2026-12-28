import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  CheckCircle2,
  Clock,
  DollarSign,
  Heart,
  Lock,
  PawPrint,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  Users,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { formatPetBrl, type PrestadorPetRow } from "@/lib/petsCatalog";

export default function AdminPetsDashboardPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    totalPj: 0,
    totalPf: 0,
    vetsApproved: 0,
    vetsPending: 0,
    totalPedidos: 0,
    totalAgendamentos: 0,
    gmvTotal: 0,
    escrowRetidoCount: 0,
    escrowLiberadoCount: 0,
    comunidadeAtivos: 0,
  });

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const [provRes, pedRes, agRes, commRes] = await Promise.all([
        supabase.from("prestador_pet").select("id, tipo_pessoa, tipo_perfil, subcategorias, crmv_status, ativo"),
        supabase.from("pet_pedidos").select("id, valor_total, payment_status, repasse_liberado"),
        supabase.from("pet_agendamentos").select("id, valor_total, payment_status, repasse_liberado"),
        supabase.from("pet_comunidade_posts").select("id, status"),
      ]);

      const provs = (Array.isArray(provRes.data) ? provRes.data : []) as Partial<PrestadorPetRow>[];
      const peds = Array.isArray(pedRes.data) ? pedRes.data : [];
      const ags = Array.isArray(agRes.data) ? agRes.data : [];
      const comms = Array.isArray(commRes.data) ? commRes.data : [];

      const totalPj = provs.filter((p) => p.tipo_pessoa === "PJ").length;
      const totalPf = provs.filter((p) => p.tipo_pessoa !== "PJ").length;
      const isVet = (p: Partial<PrestadorPetRow>) =>
        p.tipo_perfil === "veterinario" || (Array.isArray(p.subcategorias) && p.subcategorias.includes("veterinario"));
      const vetsApproved = provs.filter((p) => isVet(p) && p.crmv_status === "approved").length;
      const vetsPending = provs.filter((p) => isVet(p) && p.crmv_status === "pending").length;

      const allFin = [...peds, ...ags];
      const gmvTotal = allFin
        .filter((r: any) => ["paid", "paid_held"].includes(String(r.payment_status || "").toLowerCase()))
        .reduce((s: number, r: any) => s + Number(r.valor_total || 0), 0);
      const escrowRetidoCount = allFin.filter(
        (r: any) => String(r.payment_status || "").toLowerCase() === "paid_held" && !r.repasse_liberado,
      ).length;
      const escrowLiberadoCount = allFin.filter((r: any) => Boolean(r.repasse_liberado)).length;
      const comunidadeAtivos = comms.filter((c: any) => c.status === "ativo").length;

      setStats({
        totalPj,
        totalPf,
        vetsApproved,
        vetsPending,
        totalPedidos: peds.length,
        totalAgendamentos: ags.length,
        gmvTotal,
        escrowRetidoCount,
        escrowLiberadoCount,
        comunidadeAtivos,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const cards = [
    { label: "Estabelecimentos (CNPJ)", value: stats.totalPj, Icon: Building2, color: "text-amber-400", path: "/admin/pets/estabelecimentos" },
    { label: "Autônomos (CPF)", value: stats.totalPf, Icon: Users, color: "text-sky-400", path: "/admin/pets/profissionais" },
    { label: "Veterinários CRMV ✓", value: stats.vetsApproved, Icon: CheckCircle2, color: "text-emerald-400", path: "/admin/pets/kyc" },
    { label: "CRMVs Pendentes", value: stats.vetsPending, Icon: Clock, color: "text-amber-300", path: "/admin/pets/kyc" },
    { label: "Pedidos & Agendamentos", value: stats.totalPedidos + stats.totalAgendamentos, Icon: PawPrint, color: "text-white", path: "/admin/pets/operacoes" },
    { label: "GMV Total Pets", value: formatPetBrl(stats.gmvTotal), Icon: DollarSign, color: "text-emerald-400", path: "/admin/pets/operacoes" },
    { label: "🔒 Retido (PIN) / ✅ Liberado", value: `${stats.escrowRetidoCount} / ${stats.escrowLiberadoCount}`, Icon: Lock, color: "text-amber-300", path: "/admin/pets/operacoes" },
    { label: "Comunidade (Adoção/Perdidos)", value: stats.comunidadeAtivos, Icon: Heart, color: "text-pink-400", path: "/admin/pets/comunidade" },
  ];

  return (
    <div className="p-4 sm:p-6 space-y-6" data-testid="admin-pets-dashboard-page">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="m-0 text-xl font-extrabold text-white flex items-center gap-2">
            <PawPrint className="w-5 h-5 text-emerald-400" />
            Pets — Painel Executivo
          </h1>
          <p className="m-0 mt-1 text-xs text-zinc-400">
            5 Pilares · Opção 2 CRMV (Fail-Closed exclusivo para Veterinários) · Escrow + PIN 4 dígitos
          </p>
        </div>
        <button
          type="button"
          onClick={loadStats}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-200 hover:bg-zinc-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Atualizar
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {cards.map(({ label, value, Icon, color, path }) => (
          <button
            key={label}
            type="button"
            onClick={() => navigate(path)}
            className="text-left rounded-2xl bg-[#121215] border border-zinc-800 hover:border-zinc-700 p-4 space-y-2 transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-zinc-400">{label}</span>
              <Icon className={`w-4 h-4 ${color}`} />
            </div>
            <div className={`text-2xl font-mono font-black ${color}`}>{value}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {[
          { title: "Validar CRMVs & KYC Pets", desc: "Aprovar/Recusar CRMV de veterinários e conferir CNH/CNPJ.", path: "/admin/pets/kyc", Icon: ShieldCheck },
          { title: "Estabelecimentos (CNPJ)", desc: "Casas de Ração, Pet Shops, Clínicas PJ e Hotéis PJ.", path: "/admin/pets/estabelecimentos", Icon: Building2 },
          { title: "Profissionais (CPF & Vets)", desc: "Dog Walkers, Pet Sitters, Banho & Tosa e Veterinários.", path: "/admin/pets/profissionais", Icon: Stethoscope },
          { title: "Operações & Override PIN", desc: "Pedidos de ração, agendamentos, fotos e Escrow.", path: "/admin/pets/operacoes", Icon: Lock },
          { title: "Comunidade Adoção & Perdidos", desc: "Moderação de anúncios gratuitos (proibida venda).", path: "/admin/pets/comunidade", Icon: Heart },
          { title: "Equipe / Associação Pets", desc: "Colaboradores e gestão vinculada da categoria.", path: "/admin/pets/colaboradores", Icon: Users },
        ].map(({ title, desc, path, Icon }) => (
          <button
            key={path}
            type="button"
            onClick={() => navigate(path)}
            className="text-left rounded-2xl bg-[#121215] border border-zinc-800 hover:border-emerald-500/40 p-4 space-y-1.5 transition-all"
          >
            <div className="flex items-center gap-2 text-sm font-extrabold text-white">
              <Icon className="w-4 h-4 text-emerald-400" /> {title}
            </div>
            <p className="m-0 text-xs text-zinc-400">{desc}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
