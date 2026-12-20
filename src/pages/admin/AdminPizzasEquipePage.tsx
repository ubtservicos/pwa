import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  ExternalLink,
  Loader2,
  Pizza,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { getEstablishmentRoleLabel } from "@/lib/accessControl";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";

interface PizzaEstabOption {
  id: string;
  nome_fantasia: string;
  status?: string | null;
}

interface PizzaTeamRow {
  id: string;
  estabelecimento_id: string;
  estabelecimento_nome: string;
  user_id: string;
  role: string;
  role_label: string;
  nome: string;
  email: string;
  telefone: string;
  ativo: boolean;
}

function normalizeRoleFilterKey(role: string): string {
  const norm = String(role || "").toLowerCase();
  if (norm === "prestador" || norm === "entregador") return "prestador";
  return norm;
}

export default function AdminPizzasEquipePage() {
  const navigate = useNavigate();
  const [establishments, setEstablishments] = useState<PizzaEstabOption[]>([]);
  const [members, setMembers] = useState<PizzaTeamRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedEstabId, setSelectedEstabId] = useState<string>("todos");
  const [selectedRole, setSelectedRole] = useState<string>("todos");
  const [search, setSearch] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data: estabRows, error: estabErr } = await (supabase as any)
        .from("estabelecimentos")
        .select("id, nome_fantasia, categoria_principal, status")
        .in("categoria_principal", ["pizzas", "pizza", "pizzaria"])
        .order("nome_fantasia", { ascending: true });

      if (estabErr) throw estabErr;

      const pizzaEstabs: PizzaEstabOption[] = Array.isArray(estabRows)
        ? estabRows.map((e: any) => ({
            id: String(e.id),
            nome_fantasia: String(e.nome_fantasia || "Pizzaria Parceira"),
            status: e.status ?? null,
          }))
        : [];
      setEstablishments(pizzaEstabs);

      if (pizzaEstabs.length === 0) {
        setMembers([]);
        return;
      }

      const estabIds = pizzaEstabs.map((e) => e.id);
      const estabNameById = new Map(pizzaEstabs.map((e) => [e.id, e.nome_fantasia]));

      const { data: memRows, error: memErr } = await (supabase as any)
        .from("estabelecimento_memberships")
        .select("id, estabelecimento_id, user_id, role, ativo")
        .in("estabelecimento_id", estabIds)
        .eq("ativo", true);

      if (memErr) throw memErr;

      const rawMembers = Array.isArray(memRows) ? memRows : [];
      const userIds = Array.from(
        new Set(rawMembers.map((m: any) => m.user_id).filter((u: any): u is string => Boolean(u))),
      );

      const userInfoMap = new Map<
        string,
        { nome?: string | null; email?: string | null; telefone?: string | null }
      >();

      if (userIds.length > 0) {
        try {
          const [uRes, pRes] = await Promise.all([
            (supabase as any)
              .from("usuarios")
              .select("id, nome, email, telefone")
              .in("id", userIds),
            (supabase as any)
              .from("profiles")
              .select("id, name, email, phone")
              .in("id", userIds),
          ]);
          if (Array.isArray(pRes?.data)) {
            for (const p of pRes.data) {
              userInfoMap.set(String(p.id), {
                nome: p.name || null,
                email: p.email || null,
                telefone: p.phone || null,
              });
            }
          }
          if (Array.isArray(uRes?.data)) {
            for (const u of uRes.data) {
              const prev = userInfoMap.get(String(u.id)) || {};
              userInfoMap.set(String(u.id), {
                nome: u.nome || prev.nome || null,
                email: u.email || prev.email || null,
                telefone: u.telefone || prev.telefone || null,
              });
            }
          }
        } catch {
          // fallback silencioso
        }
      }

      const normalized: PizzaTeamRow[] = rawMembers.map((m: any) => {
        const uid = String(m.user_id || "");
        const info = userInfoMap.get(uid);
        const roleLabel = getEstablishmentRoleLabel(m.role, "pizzas");
        const cleanName =
          (info?.nome && info.nome.trim()) ||
          (info?.email ? info.email.split("@")[0] : null) ||
          roleLabel;

        return {
          id: String(m.id),
          estabelecimento_id: String(m.estabelecimento_id),
          estabelecimento_nome:
            estabNameById.get(String(m.estabelecimento_id)) || "Pizzaria Parceira",
          user_id: uid,
          role: String(m.role || "colaborador"),
          role_label: roleLabel,
          nome: cleanName,
          email: info?.email || "—",
          telefone: info?.telefone || "—",
          ativo: Boolean(m.ativo),
        };
      });

      setMembers(normalized);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar a equipe das Pizzarias.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (selectedEstabId !== "todos" && m.estabelecimento_id !== selectedEstabId) {
        return false;
      }
      if (selectedRole !== "todos" && normalizeRoleFilterKey(m.role) !== selectedRole) {
        return false;
      }
      if (!q) return true;
      return (
        m.nome.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.telefone.toLowerCase().includes(q) ||
        m.estabelecimento_nome.toLowerCase().includes(q) ||
        m.role_label.toLowerCase().includes(q)
      );
    });
  }, [members, selectedEstabId, selectedRole, search]);

  const sortExtractors = useMemo(
    () => ({
      nome: (r: PizzaTeamRow) => r.nome,
      estabelecimento: (r: PizzaTeamRow) => r.estabelecimento_nome,
      role: (r: PizzaTeamRow) => r.role_label,
    }),
    [],
  );

  const { sortedRows, sortConfig, toggleSort } = useTableSort(filteredMembers, sortExtractors, {
    key: "nome",
    direction: "asc",
  });

  return (
    <div
      data-testid="admin-pizzas-equipe-page"
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto"
    >
      {/* Header */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
            <Users size={22} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-sans text-xl font-bold text-white m-0">
                Equipe — Pizzas
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/35">
                {filteredMembers.length} integrante(s)
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1 m-0">
              Gestores, Colaboradores e Entregadores vinculados às Pizzarias parceiras, filtráveis
              por Estabelecimento.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer self-start md:self-auto"
        >
          <RefreshCw
            size={14}
            className={loading ? "animate-spin text-[#00E676]" : "text-[#00E676]"}
          />
          <span>Atualizar</span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Filtros: Estabelecimento + Cargo + Busca */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-4 space-y-1">
          <label
            htmlFor="pizzas-equipe-estab-select"
            className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1"
          >
            <Building2 size={11} className="text-[#00E676]" />
            <span>Estabelecimento</span>
          </label>
          <select
            id="pizzas-equipe-estab-select"
            data-testid="admin-pizzas-equipe-estab-filter"
            value={selectedEstabId}
            onChange={(e) => setSelectedEstabId(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
          >
            <option value="todos">
              Todos os estabelecimentos ({establishments.length})
            </option>
            {establishments.map((est) => (
              <option key={est.id} value={est.id}>
                {est.nome_fantasia}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3 space-y-1">
          <label
            htmlFor="pizzas-equipe-role-select"
            className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block"
          >
            Papel / Cargo
          </label>
          <select
            id="pizzas-equipe-role-select"
            data-testid="admin-pizzas-equipe-role-filter"
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
          >
            <option value="todos">Todos os cargos</option>
            <option value="gestao">Gestor</option>
            <option value="gerencia">Gerente</option>
            <option value="colaborador">Colaborador</option>
            <option value="prestador">Entregador</option>
          </select>
        </div>

        <div className="md:col-span-5 space-y-1">
          <label
            htmlFor="pizzas-equipe-search-input"
            className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block"
          >
            Buscar integrante
          </label>
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500"
            />
            <input
              id="pizzas-equipe-search-input"
              data-testid="admin-pizzas-equipe-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nome, e-mail, telefone ou pizzaria..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
            />
          </div>
        </div>
      </div>

      {/* Tabela de Integrantes */}
      {loading ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
          <Loader2 size={16} className="animate-spin text-[#00E676]" />
          <span>Carregando equipe das Pizzarias...</span>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 overflow-x-auto no-scrollbar">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-zinc-800 bg-[#09090B]/60">
                <SortableTableHeader
                  label="Funcionário"
                  sortKey="nome"
                  sortConfig={sortConfig}
                  onSort={toggleSort}
                />
                <SortableTableHeader
                  label="Estabelecimento (Pizzaria)"
                  sortKey="estabelecimento"
                  sortConfig={sortConfig}
                  onSort={toggleSort}
                />
                <SortableTableHeader
                  label="Cargo"
                  sortKey="role"
                  sortConfig={sortConfig}
                  onSort={toggleSort}
                />
                <th className="py-3 px-4 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  Contato
                </th>
                <th className="py-3 px-4 text-right text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  Loja
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-xs text-zinc-500">
                    Nenhum integrante encontrado para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                sortedRows.map((row) => (
                  <tr
                    key={row.id}
                    data-testid={`admin-pizzas-equipe-row-${row.id}`}
                    className="border-b border-zinc-800/70 hover:bg-zinc-900/50 text-xs"
                  >
                    <td className="py-3 px-4 font-bold text-white">{row.nome}</td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center gap-1.5 text-zinc-200 font-semibold">
                        <Pizza size={12} className="text-[#00E676]" />
                        {row.estabelecimento_nome}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[10px] font-bold text-[#00E676]">
                        {row.role_label}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-zinc-300">
                      <div>{row.email}</div>
                      {row.telefone !== "—" && (
                        <div className="text-[11px] font-mono text-zinc-400">{row.telefone}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => navigate(`/admin/estabelecimentos/${row.estabelecimento_id}`)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#09090B] hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Abrir</span>
                        <ExternalLink size={11} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
