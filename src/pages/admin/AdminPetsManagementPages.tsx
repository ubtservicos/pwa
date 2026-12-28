import { useCallback, useEffect, useState } from "react";
import {
  Ban,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Heart,
  KeyRound,
  Lock,
  Search,
  Stethoscope,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAdminToast } from "@/components/admin/AdminToast";
import {
  formatPetBrl,
  getPetCrmvStatusBadge,
  type PetComunidadePostRow,
  type PrestadorPetRow,
} from "@/lib/petsCatalog";

export function AdminPetsEstabelecimentosPage() {
  const toast = useAdminToast();
  const [rows, setRows] = useState<PrestadorPetRow[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase
        .from("prestador_pet")
        .select("*")
        .eq("tipo_pessoa", "PJ")
        .order("created_at", { ascending: false });
      setRows(Array.isArray(data) ? (data as PrestadorPetRow[]) : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleBlock = async (row: PrestadorPetRow) => {
    const nextAtivo = !row.ativo;
    await supabase.from("prestador_pet").update({ ativo: nextAtivo, is_online: nextAtivo ? row.is_online : false }).eq("id", row.id);
    toast.show(nextAtivo ? "Estabelecimento reativado." : "Estabelecimento bloqueado disciplinarmente.");
    void load();
  };

  const filtered = rows.filter((r) =>
    `${r.nome_fantasia || ""} ${r.cnpj || ""} ${r.bairro || ""}`.toLowerCase().includes(q.trim().toLowerCase()),
  );

  return (
    <div className="p-4 sm:p-6 space-y-4" data-testid="admin-pets-estabelecimentos-page">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="m-0 text-xl font-extrabold text-white flex items-center gap-2">
          <Building2 className="w-5 h-5 text-amber-400" /> Pets · Estabelecimentos (CNPJ)
        </h1>
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar nome, CNPJ ou bairro..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white"
          />
        </div>
      </div>

      {loading ? (
        <div className="text-xs text-zinc-400 py-8 text-center">Carregando...</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
          Nenhum estabelecimento CNPJ encontrado.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((row) => (
            <div key={row.id} className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="m-0 text-sm font-extrabold text-white">{row.nome_fantasia}</p>
                <p className="m-0 text-xs font-mono text-zinc-400">
                  CNPJ {row.cnpj || "—"} · {row.bairro || "Ubatuba"} · Frete {formatPetBrl(row.taxa_entrega)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggleBlock(row)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-extrabold border ${
                  row.ativo
                    ? "bg-red-500/15 border-red-500/40 text-red-300"
                    : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                }`}
              >
                {row.ativo ? <Ban className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                {row.ativo ? "Bloquear" : "Reativar"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AdminPetsProfissionaisPage() {
  const toast = useAdminToast();
  const [rows, setRows] = useState<PrestadorPetRow[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase
        .from("prestador_pet")
        .select("*")
        .order("created_at", { ascending: false });
      const all = (Array.isArray(data) ? data : []) as PrestadorPetRow[];
      setRows(
        all.filter(
          (r) =>
            r.tipo_pessoa === "PF" ||
            r.tipo_perfil === "veterinario" ||
            (r.subcategorias || []).includes("veterinario"),
        ),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleBlock = async (row: PrestadorPetRow) => {
    const nextAtivo = !row.ativo;
    await supabase.from("prestador_pet").update({ ativo: nextAtivo, is_online: nextAtivo ? row.is_online : false }).eq("id", row.id);
    toast.show(nextAtivo ? "Profissional reativado." : "Profissional bloqueado.");
    void load();
  };

  const filtered = rows.filter((r) =>
    `${r.nome_fantasia || ""} ${r.cpf || ""} ${r.crmv_numero || ""}`.toLowerCase().includes(q.trim().toLowerCase()),
  );

  return (
    <div className="p-4 sm:p-6 space-y-4" data-testid="admin-pets-profissionais-page">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="m-0 text-xl font-extrabold text-white flex items-center gap-2">
          <Stethoscope className="w-5 h-5 text-emerald-400" /> Pets · Profissionais (CPF &amp; Veterinários)
        </h1>
        <input
          type="text"
          placeholder="Buscar nome, CPF ou CRMV..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="w-full sm:w-72 px-3 py-2 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white"
        />
      </div>

      {loading ? (
        <div className="text-xs text-zinc-400 py-8 text-center">Carregando...</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
          Nenhum profissional encontrado.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((row) => {
            const badge = getPetCrmvStatusBadge(row.crmv_status);
            return (
              <div key={row.id} className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <p className="m-0 text-sm font-extrabold text-white">{row.nome_fantasia}</p>
                  <p className="m-0 text-xs text-zinc-400">
                    {row.tipo_pessoa} {row.cpf || row.cnpj || "—"}
                    {row.crmv_numero ? ` · CRMV-${row.crmv_uf || "SP"} ${row.crmv_numero} (${badge.label})` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleBlock(row)}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-extrabold border ${
                    row.ativo
                      ? "bg-red-500/15 border-red-500/40 text-red-300"
                      : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                  }`}
                >
                  {row.ativo ? "Suspender" : "Reativar"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AdminPetsOperacoesPage() {
  const toast = useAdminToast();
  const [pedidos, setPedidos] = useState<any[]>([]);
  const [agendamentos, setAgendamentos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pedRes, agRes] = await Promise.all([
        supabase.from("pet_pedidos").select("*").order("created_at", { ascending: false }).limit(50),
        supabase.from("pet_agendamentos").select("*").order("created_at", { ascending: false }).limit(50),
      ]);
      setPedidos(Array.isArray(pedRes.data) ? pedRes.data : []);
      setAgendamentos(Array.isArray(agRes.data) ? agRes.data : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdminOverridePin = async (kind: "pet_pedido" | "pet_servico", id: string) => {
    setBusyId(id);
    try {
      const rpcName =
        kind === "pet_pedido"
          ? "confirm_pet_pedido_pin_and_release_escrow"
          : "confirm_pet_agendamento_pin_and_release_escrow";
      const params = kind === "pet_pedido" ? { p_pedido_id: id, p_pin: null } : { p_agendamento_id: id, p_pin: null };
      const { data, error } = await supabase.rpc(rpcName, params);
      if (error || !data?.ok) throw new Error(data?.message || error?.message || "Erro no override Admin.");
      toast.show("Override Admin executado e Escrow liberado com auditoria.");
      await load();
    } catch (e: any) {
      toast.show(e?.message || "Falha no override Admin.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5" data-testid="admin-pets-operacoes-page">
      <h1 className="m-0 text-xl font-extrabold text-white flex items-center gap-2">
        <Lock className="w-5 h-5 text-amber-400" /> Pets · Operações, Escrow &amp; Override PIN
      </h1>

      {loading ? (
        <div className="text-xs text-zinc-400 py-8 text-center">Carregando operações...</div>
      ) : (
        <div className="space-y-3">
          {agendamentos.map((ag) => (
            <div key={ag.id} className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="m-0 text-sm font-extrabold text-white">{ag.servico_nome}</p>
                <p className="m-0 text-xs text-zinc-400">
                  {ag.data_agendamento} {ag.hora_agendamento} · {formatPetBrl(ag.valor_total)} ·{" "}
                  {ag.repasse_liberado ? "✅ Liberado" : ag.payment_status === "paid_held" ? "🔒 Retido (PIN)" : ag.payment_status}
                </p>
              </div>
              {ag.payment_status === "paid_held" && !ag.repasse_liberado && (
                <button
                  type="button"
                  disabled={busyId === ag.id}
                  onClick={() => handleAdminOverridePin("pet_servico", ag.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-400 text-zinc-950 font-extrabold text-xs"
                >
                  <KeyRound className="w-3.5 h-3.5" /> Override Admin PIN
                </button>
              )}
            </div>
          ))}

          {pedidos.map((ped) => (
            <div key={ped.id} className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="m-0 text-sm font-extrabold text-white">
                  Pedido Rações #{String(ped.id).slice(0, 6).toUpperCase()}
                </p>
                <p className="m-0 text-xs text-zinc-400">
                  {formatPetBrl(ped.valor_total)} (Frete {formatPetBrl(ped.taxa_entrega)}) ·{" "}
                  {ped.repasse_liberado ? "✅ Liberado" : ped.payment_status === "paid_held" ? "🔒 Retido (PIN)" : ped.payment_status}
                </p>
              </div>
              {ped.payment_status === "paid_held" && !ped.repasse_liberado && (
                <button
                  type="button"
                  disabled={busyId === ped.id}
                  onClick={() => handleAdminOverridePin("pet_pedido", ped.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-400 text-zinc-950 font-extrabold text-xs"
                >
                  <KeyRound className="w-3.5 h-3.5" /> Override Admin PIN
                </button>
              )}
            </div>
          ))}

          {agendamentos.length === 0 && pedidos.length === 0 && (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
              Nenhuma operação Pet registrada ainda.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AdminPetsComunidadePage() {
  const toast = useAdminToast();
  const [posts, setPosts] = useState<PetComunidadePostRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase
        .from("pet_comunidade_posts")
        .select("*")
        .order("created_at", { ascending: false });
      setPosts(Array.isArray(data) ? (data as PetComunidadePostRow[]) : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleModerate = async (post: PetComunidadePostRow) => {
    const nextStatus = post.status === "oculto_admin" ? "ativo" : "oculto_admin";
    await supabase
      .from("pet_comunidade_posts")
      .update({
        status: nextStatus,
        motivo_ocultacao_admin: nextStatus === "oculto_admin" ? "Removido pela moderação Admin UBT" : null,
      })
      .eq("id", post.id);
    toast.show(nextStatus === "oculto_admin" ? "Anúncio ocultado pela moderação." : "Anúncio restaurado.");
    void load();
  };

  return (
    <div className="p-4 sm:p-6 space-y-4" data-testid="admin-pets-comunidade-page">
      <h1 className="m-0 text-xl font-extrabold text-white flex items-center gap-2">
        <Heart className="w-5 h-5 text-pink-400" /> Pets · Moderação Comunidade (Adoção &amp; Perdidos)
      </h1>
      {loading ? (
        <div className="text-xs text-zinc-400 py-8 text-center">Carregando publicações...</div>
      ) : posts.length === 0 ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
          Nenhuma publicação comunitária registrada.
        </div>
      ) : (
        <div className="space-y-3">
          {posts.map((post) => (
            <div key={post.id} className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <p className="m-0 text-sm font-extrabold text-white">
                  [{post.tipo.toUpperCase()}] {post.titulo}
                </p>
                <p className="m-0 text-xs text-zinc-400">
                  {post.bairro_ou_praia} · Status: {post.status} · Denúncias: {post.denuncias_count}
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggleModerate(post)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-extrabold border ${
                  post.status === "oculto_admin"
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-red-500/15 border-red-500/40 text-red-300"
                }`}
              >
                {post.status === "oculto_admin" ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                {post.status === "oculto_admin" ? "Restaurar" : "Ocultar anúncio"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
