import { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Search, Clock, Check, X, Anchor } from "lucide-react";
import { Card, Avatar, Pill } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { supabase } from "@/lib/supabase";
import {
  BARCO_KYC_DOC_DEFINITIONS,
  BARCO_KYC_NON_RESTRICTIVE_NOTICE,
  normalizeBarcoKycDocsStatus,
} from "@/lib/barcosCatalog";

type KycPendingVertical = "mototaxi" | "carro" | "ambulante" | "diarista" | "arte_cultura" | "barcos" | "pets";

export default function AdminKycListPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useAdminToast();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const initialParamVertical = searchParams.get("vertical") as KycPendingVertical | null;
  const [verticalFilter, setVerticalFilter] = useState<"all" | KycPendingVertical>(
    initialParamVertical &&
      ["mototaxi", "carro", "ambulante", "diarista", "arte_cultura", "barcos", "pets"].includes(
        initialParamVertical,
      )
      ? initialParamVertical
      : "all",
  );

  const fetchPendingKycs = async () => {
    setLoading(true);
    try {
      // 1. Fetch pending mototaxi, carros, ambulantes, diaristas, arte_cultura, barcos & pets (CRMV) records directly from SSOT
      const [motoRes, carroRes, ambRes, diaRes, arteRes, barcosRes, petsRes, profilesRes, usersRes] = await Promise.all([
        supabase
          .from("prestador_mototaxi")
          .select("*")
          .eq("kyc_status", "pending")
          .order("created_at", { ascending: false }),
        supabase
          .from("prestador_carro")
          .select("*")
          .eq("kyc_status", "pending")
          .order("created_at", { ascending: false }),
        supabase
          .from("prestador_ambulante")
          .select("*")
          .eq("kyc_status", "pending")
          .order("created_at", { ascending: false }),
        supabase
          .from("diarista_perfis")
          .select("*")
          .eq("kyc_status", "pending")
          .order("created_at", { ascending: false }),
        supabase
          .from("arte_cultura_organizacoes")
          .select("*")
          .eq("kyc_status", "pending")
          .order("created_at", { ascending: false }),
        supabase
          .from("barco_embarcacoes")
          .select("*")
          .order("created_at", { ascending: false }),
        supabase
          .from("prestador_pet")
          .select("*")
          .eq("crmv_status", "pending")
          .order("created_at", { ascending: false }),
        supabase
          .from("profiles")
          .select("id, name, phone, role, is_active, created_at"),
        supabase
          .from("usuarios")
          .select("id, nome, email, telefone, role, status, created_at"),
      ]);

      if (motoRes.error) {
        console.error("Erro ao buscar prestador_mototaxi:", motoRes.error);
      }
      if (carroRes.error) {
        console.error("Erro ao buscar prestador_carro:", carroRes.error);
      }
      if (ambRes.error) {
        console.error("Erro ao buscar prestador_ambulante:", ambRes.error);
      }
      if (diaRes.error) {
        console.error("Erro ao buscar diarista_perfis:", diaRes.error);
      }
      if (arteRes.error) {
        console.error("Erro ao buscar arte_cultura_organizacoes:", arteRes.error);
      }

      const profilesMap = new Map((profilesRes.data || []).map((p: any) => [p.id, p]));
      const usuariosMap = new Map((usersRes.data || []).map((u: any) => [u.id, u]));

      const mapCandidate = (row: any, vertical: KycPendingVertical) => {
        const profile = profilesMap.get(row.user_id);
        const usuario = usuariosMap.get(row.user_id);
        const defaultName =
          vertical === "carro"
            ? "Candidato Carros"
            : vertical === "ambulante"
              ? "Candidato Ambulantes"
              : vertical === "diarista"
                ? "Candidata Diaristas"
                : vertical === "arte_cultura"
                  ? "Cadastro Arte & Cultura"
                  : "Candidato Mototaxi";
        const candidateName =
          (vertical === "arte_cultura" ? row.nome_evento_ou_entidade : null) ||
          (vertical === "ambulante" ? row.nome_comercial : null) ||
          (vertical === "diarista" ? row.nome : null) ||
          usuario?.nome ||
          profile?.name ||
          defaultName;
        const candidateContact =
          usuario?.email ||
          (row.telefone ? `Tel: ${row.telefone}` : null) ||
          (usuario?.telefone ? `Tel: ${usuario.telefone}` : null) ||
          (profile?.phone ? `Tel: ${profile.phone}` : `${candidateName.toLowerCase().replace(/\s+/g, ".")}@ubt.app`);

        return {
          id: row.user_id,
          vertical,
          name: candidateName,
          role: usuario?.role || profile?.role || "prestador",
          email: candidateContact,
          createdAt: row.created_at || row.updated_at || usuario?.created_at || profile?.created_at || new Date().toISOString(),
          kycStatus: "pending",
          category:
            vertical === "carro"
              ? "Carros"
              : vertical === "ambulante"
                ? "Ambulantes"
                : vertical === "diarista"
                  ? "Diaristas"
                  : vertical === "arte_cultura"
                    ? "Arte & Cultura"
                    : "Mototaxi",
          tipoAtuacao: row.tipo_atuacao,
          plate: row.plate,
          model: row.model,
          praia: row.praia_referencia,
          cpf: row.cpf,
        };
      };

      const mappedMototaxi = (motoRes.data || []).map((moto: any) => mapCandidate(moto, "mototaxi"));
      const mappedCarros = (carroRes.data || []).map((carro: any) => mapCandidate(carro, "carro"));
      const mappedAmbulantes = (ambRes.data || []).map((amb: any) => mapCandidate(amb, "ambulante"));
      const mappedDiaristas = (diaRes.data || []).map((dia: any) => mapCandidate(dia, "diarista"));
      const mappedArteCultura = (arteRes.data || []).map((arte: any) => mapCandidate(arte, "arte_cultura"));
      const mappedBarcos = (barcosRes?.data || [])
        .filter((b: any) => b.kyc_status === "pending" || !b.kyc_aprovado_em)
        .map((boat: any) => {
          const profile = profilesMap.get(boat.prestador_id);
          const usuario = usuariosMap.get(boat.prestador_id);
          const docs = normalizeBarcoKycDocsStatus(boat);
          return {
            id: boat.id,
            boatId: boat.id,
            userId: boat.prestador_id,
            vertical: "barcos" as KycPendingVertical,
            name: boat.nome_embarcacao || usuario?.nome || profile?.name || "Embarcação UBT",
            captainName: usuario?.nome || profile?.name || "Comandante UBT",
            role: usuario?.role || profile?.role || "prestador",
            email: usuario?.email || profile?.phone || "—",
            createdAt: boat.created_at || boat.updated_at || new Date().toISOString(),
            kycStatus: boat.kyc_status || "pending",
            category: "Barcos",
            barcoDocs: docs,
            inscricaoCapitania: boat.inscricao_capitania || null,
          };
        });
      const mappedPetsCrmv = (petsRes?.data || []).map((petRow: any) => {
        const profile = profilesMap.get(petRow.user_id);
        const usuario = usuariosMap.get(petRow.user_id);
        return {
          id: petRow.id,
          userId: petRow.user_id,
          vertical: "pets" as KycPendingVertical,
          name: petRow.nome_fantasia || usuario?.nome || profile?.name || "Veterinário Pet UBT",
          role: usuario?.role || profile?.role || "prestador",
          email: usuario?.email || petRow.whatsapp || "—",
          createdAt: petRow.created_at || petRow.updated_at || new Date().toISOString(),
          kycStatus: petRow.crmv_status || "pending",
          category: "Pets · CRMV",
          crmvLabel: petRow.crmv_numero ? `CRMV-${petRow.crmv_uf || "SP"} ${petRow.crmv_numero}` : "CRMV pendente",
        };
      });
      const combined = [
        ...mappedPetsCrmv,
        ...mappedBarcos,
        ...mappedArteCultura,
        ...mappedDiaristas,
        ...mappedAmbulantes,
        ...mappedCarros,
        ...mappedMototaxi,
      ].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

      setUsers(combined);
    } catch (e) {
      console.error("Erro ao buscar KYCs pendentes:", e);
      toast.show("Erro ao carregar lista de KYCs.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPendingKycs();
  }, []);

  const setKyc = async (
    id: string,
    vertical: KycPendingVertical,
    status: "approved" | "rejected",
  ) => {
    if (vertical === "pets") {
      try {
        const { error: petErr } = await supabase.rpc("admin_review_pet_crmv", {
          p_provider_id: id,
          p_decision: status,
          p_motivo: status === "rejected" ? "Revisão solicitada via /admin/kyc-pendentes" : null,
        });
        if (petErr) throw petErr;
        toast.show(
          status === "approved"
            ? "CRMV Veterinário (Pets) aprovado com selo CRMV Verificado ✓!"
            : "CRMV Veterinário (Pets) marcado para reenvio.",
        );
        setUsers((prev) => prev.filter((u) => !(u.id === id && u.vertical === "pets")));
      } catch (e) {
        console.error("Erro ao atualizar CRMV de Pets:", e);
        toast.show("Erro ao atualizar validação de CRMV.");
      }
      return;
    }

    if (vertical === "barcos") {
      try {
        const nowIso = new Date().toISOString();
        const isApproved = status === "approved";
        const payload: Record<string, any> = {
          kyc_status: status,
          updated_at: nowIso,
        };
        if (isApproved) {
          payload.kyc_aprovado_em = nowIso;
        }
        const { error: barcoErr } = await supabase
          .from("barco_embarcacoes")
          .update(payload)
          .eq("id", id);
        if (barcoErr) throw barcoErr;
        toast.show(
          isApproved
            ? "Documentação náutica (Barcos) conferida e aprovada!"
            : "Documentação náutica (Barcos) sinalizada para revisão.",
        );
        setUsers((prev) => prev.filter((u) => !(u.id === id && u.vertical === "barcos")));
      } catch (e) {
        console.error("Erro ao atualizar KYC de Barcos:", e);
        toast.show("Erro ao atualizar conferência documental de Barcos.");
      }
      return;
    }

    if (vertical === "arte_cultura") {
      try {
        const isApproved = status === "approved";
        const { error: arteErr } = await supabase
          .from("arte_cultura_organizacoes")
          .update({
            kyc_status: status,
            ativo: isApproved,
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", id);

        if (arteErr) throw arteErr;

        try {
          await supabase.from("notificacoes").insert({
            user_id: id,
            title: isApproved
              ? "Cadastro Arte & Cultura aprovado!"
              : "Cadastro Arte & Cultura precisa de revisão",
            message: isApproved
              ? "Seu cadastro cultural foi validado pela equipe UBT. Você já pode publicar eventos na agenda de Ubatuba."
              : "Seu cadastro cultural foi reprovado na verificação antifraude. Revise os dados no aplicativo.",
            type: isApproved ? "kyc_approved" : "kyc_rejected",
          });
        } catch {
          // ignore optional notification error
        }

        toast.show(
          isApproved
            ? "KYC (Arte & Cultura) aprovado com sucesso! Publicação de eventos liberada."
            : "KYC (Arte & Cultura) reprovado.",
        );
        setUsers((prev) => prev.filter((u) => !(u.id === id && u.vertical === vertical)));
      } catch (e) {
        console.error("Erro ao atualizar KYC de Arte & Cultura:", e);
        toast.show("Erro ao atualizar status do KYC de Arte & Cultura.");
      }
      return;
    }

    const targetTable =
      vertical === "carro"
        ? "prestador_carro"
        : vertical === "ambulante"
          ? "prestador_ambulante"
          : vertical === "diarista"
            ? "diarista_perfis"
            : "prestador_mototaxi";
    const verticalLabel =
      vertical === "carro"
        ? "Carros"
        : vertical === "ambulante"
          ? "Ambulantes"
          : vertical === "diarista"
            ? "Diaristas"
            : "Mototáxi";
    try {
      if (status === "approved") {
        // 1. Update usuarios table to active prestador
        await supabase
          .from("usuarios")
          .update({
            role: "prestador",
            status: "active",
            under_review: false,
          })
          .eq("id", id);

        // 2. Update vertical provider table to approved
        await supabase
          .from(targetTable)
          .update({
            kyc_status: "approved",
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", id);

        // 3. Update profiles table if exists
        await supabase
          .from("profiles")
          .update({
            role: "prestador",
            is_active: true,
          })
          .eq("id", id);

        // 4. Notificação in-app (best effort)
        try {
          await supabase.from("notificacoes").insert({
            user_id: id,
            title: `Cadastro ${verticalLabel} aprovado!`,
            message: `Seus documentos de ${verticalLabel} foram validados. Você já pode ficar online e receber corridas.`,
            type: "kyc_approved",
          });
        } catch {
          // ignore optional notification error
        }

        toast.show(`KYC (${verticalLabel}) aprovado com sucesso! Prestador credenciado e ativo.`);
      } else {
        // 1. Update usuarios
        await supabase
          .from("usuarios")
          .update({
            under_review: false,
          })
          .eq("id", id);

        // 2. Update vertical provider table
        await supabase
          .from(targetTable)
          .update({
            kyc_status: "rejected",
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", id);

        try {
          await supabase.from("notificacoes").insert({
            user_id: id,
            title: `Documentos ${verticalLabel} precisam de revisão`,
            message: `Seu cadastro de ${verticalLabel} foi reprovado na verificação. Verifique seus documentos no aplicativo.`,
            type: "kyc_rejected",
          });
        } catch {
          // ignore optional notification error
        }

        toast.show(`KYC (${verticalLabel}) reprovado.`);
      }

      setUsers((prev) => prev.filter((u) => !(u.id === id && u.vertical === vertical)));
    } catch (e) {
      console.error("Erro ao atualizar KYC:", e);
      toast.show("Erro ao atualizar status do KYC.");
    }
  };

  const filtered = useMemo(
    () =>
      users.filter((u) => {
        const matchName = u.name.toLowerCase().includes(q.toLowerCase());
        const matchVertical = verticalFilter === "all" || u.vertical === verticalFilter;
        return matchName && matchVertical;
      }),
    [users, q, verticalFilter],
  );

  const kycSortExtractors = useMemo(
    () => ({
      name: (u: any) => u.name || "",
      email: (u: any) => u.email || "",
      created_at: (u: any) => new Date(u.created_at || 0).getTime(),
      vertical: (u: any) => u.verticalLabel || u.vertical || "",
    }),
    [],
  );

  const {
    sortedRows: sortedFiltered,
    sortConfig: kycSort,
    toggleSort: toggleKycSort,
  } = useTableSort(filtered, kycSortExtractors, { key: "created_at", direction: "desc" });

  if (loading) {
    return (
      <div style={{ padding: 32, display: "flex", justifyContent: "center", alignItems: "center", minHeight: "60vh" }}>
        <div style={{ fontFamily: "DM Sans", color: "var(--admin-muted)" }}>Carregando KYCs pendentes...</div>
      </div>
    );
  }

  return (
    <div style={{ padding: 32, maxWidth: 1000, margin: "0 auto" }}>
      {/* Back Button */}
      <button
        onClick={() => navigate("/admin")}
        style={{
          background: "none",
          border: "none",
          color: "var(--admin-subtle)",
          fontFamily: "DM Sans",
          fontSize: 14,
          fontWeight: 600,
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          cursor: "pointer",
          marginBottom: 24,
          transition: "color 150ms",
        }}
        onMouseEnter={(e) => (e.currentTarget.style.color = "var(--admin-text)")}
        onMouseLeave={(e) => (e.currentTarget.style.color = "var(--admin-subtle)")}
      >
        <ArrowLeft size={16} /> Voltar para o Dashboard
      </button>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16, marginBottom: 24 }}>
        <div>
          <h1 style={{ fontFamily: "Syne", fontSize: 24, fontWeight: 700, color: "var(--admin-text)", margin: 0 }}>
            Solicitações de KYC Pendentes
          </h1>
          <p style={{ fontFamily: "DM Sans", fontSize: 14, color: "var(--admin-subtle)", marginTop: 4 }}>
            Lista de usuários aguardando validação de documentos para credenciamento.
          </p>
        </div>

        {/* Search & Vertical Filter */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <select
            aria-label="Filtrar categoria KYC"
            value={verticalFilter}
            onChange={(e) => setVerticalFilter(e.target.value as "all" | KycPendingVertical)}
            style={{
              height: 40,
              background: "var(--admin-bg)",
              border: "1px solid var(--admin-border)",
              borderRadius: 10,
              padding: "0 12px",
              fontFamily: "DM Sans",
              fontSize: 13,
              color: "var(--admin-text)",
              outline: "none",
              cursor: "pointer",
            }}
          >
            <option value="all">Todas Categorias</option>
            <option value="ambulante">Ambulantes</option>
            <option value="arte_cultura">Arte &amp; Cultura</option>
            <option value="barcos">Barcos</option>
            <option value="carro">Carros</option>
            <option value="diarista">Diaristas</option>
            <option value="mototaxi">Mototaxi</option>
            <option value="pets">Pets (CRMV)</option>
          </select>

          <div style={{ position: "relative", width: 260 }}>
            <Search size={16} color="var(--admin-muted)" style={{ position: "absolute", left: 12, top: 12 }} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por nome..."
              style={{
                width: "100%",
                height: 40,
                background: "var(--admin-bg)",
                border: "1px solid var(--admin-border)",
                borderRadius: 10,
                padding: "0 14px 0 38px",
                fontFamily: "DM Sans",
                fontSize: 14,
                color: "var(--admin-text)",
                outline: "none",
              }}
            />
          </div>
        </div>
      </div>

      {/* Chips rápidos por categoria (inclui Barcos centralizado em Operações & Cadastro) */}
      <div className="flex flex-wrap items-center gap-2 mb-4" data-testid="admin-kyc-category-chips">
        {(
          [
            { key: "all", label: "Todas" },
            { key: "barcos", label: "Barcos" },
            { key: "ambulante", label: "Ambulantes" },
            { key: "arte_cultura", label: "Arte & Cultura" },
            { key: "carro", label: "Carros" },
            { key: "diarista", label: "Diaristas" },
            { key: "mototaxi", label: "Mototaxi" },
            { key: "pets", label: "Pets (CRMV)" },
          ] as const
        ).map((chip) => {
          const active = verticalFilter === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              data-testid={`admin-kyc-chip-${chip.key}`}
              onClick={() => setVerticalFilter(chip.key)}
              className={`px-3 py-1.5 rounded-full text-xs font-sans font-semibold border cursor-pointer transition ${
                active
                  ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                  : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Nota explícita não restritiva quando há embarcações Barcos visíveis */}
      {(verticalFilter === "barcos" || filtered.some((u) => u.vertical === "barcos")) && (
        <div
          data-testid="admin-kyc-barcos-nonrestrictive-note"
          className="mb-4 rounded-xl bg-sky-500/10 border border-sky-400/35 px-4 py-3 text-xs text-sky-200 flex items-start gap-2.5"
        >
          <Anchor size={16} className="text-sky-300 shrink-0 mt-0.5" />
          <div>
            <strong className="text-white">Barcos — Documentação Informativa / Não Restritiva:</strong>{" "}
            {BARCO_KYC_NON_RESTRICTIVE_NOTICE}
          </div>
        </div>
      )}

      <Card style={{ padding: 0, overflow: "hidden" }}>
        {filtered.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center", color: "var(--admin-muted)", fontFamily: "DM Sans" }}>
            Nenhuma solicitação de KYC pendente encontrada.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead style={{ background: "var(--admin-bg)" }}>
                <tr>
                  {(
                    [
                      { key: "name", label: "Nome", defaultDir: "asc" },
                      { key: "email", label: "E-mail", defaultDir: "asc" },
                      { key: "created_at", label: "Data de Cadastro", defaultDir: "desc" },
                      { key: "vertical", label: "Categoria Pretendida", defaultDir: "asc" },
                    ] as const
                  ).map((col) => (
                    <SortableTableHeader
                      key={col.key}
                      label={col.label}
                      sortKey={col.key}
                      activeKey={kycSort.key}
                      direction={kycSort.direction}
                      onSort={(k) => toggleKycSort(k, col.defaultDir)}
                      style={{
                        padding: "12px 20px",
                        fontFamily: "DM Sans",
                        fontSize: 11,
                        fontWeight: 600,
                        color: "var(--admin-muted)",
                        textTransform: "uppercase",
                        letterSpacing: 1,
                      }}
                    />
                  ))}
                  <th
                    style={{
                      textAlign: "left",
                      padding: "12px 20px",
                      fontFamily: "DM Sans",
                      fontSize: 11,
                      fontWeight: 600,
                      color: "var(--admin-muted)",
                      textTransform: "uppercase",
                      letterSpacing: 1,
                    }}
                  >
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedFiltered.map((u) => (
                  <tr
                    key={`${u.vertical}-${u.id}`}
                    data-testid={`admin-kyc-row-${u.vertical}-${u.id}`}
                    onClick={() =>
                      navigate(
                        u.vertical === "pets"
                          ? "/admin/pets/kyc"
                          : u.vertical === "barcos"
                            ? "/admin/barcos/embarcacoes"
                            : u.vertical === "arte_cultura"
                              ? `/admin/clientes/${u.id}`
                            : `/admin/kyc/${u.id}?vertical=${u.vertical}`,
                      )
                    }
                    style={{ borderBottom: "1px solid var(--admin-border)", transition: "background 100ms", cursor: "pointer" }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "var(--admin-bg)")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <td style={{ padding: "14px 20px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <Avatar name={u.name} />
                        <div>
                          <div style={{ fontFamily: "DM Sans", fontSize: 14, color: "var(--admin-text)", fontWeight: 500 }}>
                            {u.name}
                          </div>
                          {u.vertical === "arte_cultura" && u.tipoAtuacao && (
                            <div style={{ fontFamily: "DM Sans", fontSize: 11, color: "var(--admin-muted)" }}>
                              {u.tipoAtuacao === "artista_solo" ? "Artista Solo" : u.tipoAtuacao}
                            </div>
                          )}
                          {u.vertical === "barcos" && u.barcoDocs && (
                            <div
                              data-testid={`admin-kyc-barcos-docs-${u.id}`}
                              className="mt-1.5 flex flex-wrap gap-1"
                            >
                              {BARCO_KYC_DOC_DEFINITIONS.map((docDef) => {
                                const entry = u.barcoDocs[docDef.key];
                                const attached = Boolean(entry?.url);
                                return (
                                  <span
                                    key={docDef.key}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold border ${
                                      attached
                                        ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                                        : "bg-zinc-900 border-zinc-700 text-zinc-400"
                                    }`}
                                  >
                                    {docDef.shortLabel}: {attached ? "Anexado" : "Não possui"}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
                      {u.email}
                    </td>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
                      {new Date(u.createdAt).toLocaleDateString("pt-BR", { dateStyle: "long" })}
                    </td>
                    <td style={{ padding: "14px 20px" }}>
                      <Pill
                        bg={
                          u.vertical === "carro"
                            ? "rgba(6,182,212,0.14)"
                            : u.vertical === "diarista"
                              ? "rgba(168,85,247,0.14)"
                              : u.vertical === "arte_cultura"
                                ? "rgba(0,230,118,0.16)"
                                : "rgba(13,184,126,0.10)"
                        }
                        color={
                          u.vertical === "carro"
                            ? "#22D3EE"
                            : u.vertical === "diarista"
                              ? "#C084FC"
                              : u.vertical === "arte_cultura"
                                ? "#00E676"
                                : "#0DB87E"
                        }
                        size="sm"
                      >
                        {u.category}
                      </Pill>
                    </td>
                    <td style={{ padding: "14px 20px" }}>
                      <div style={{ display: "flex", gap: 8 }} onClick={(e) => e.stopPropagation()}>
                        <button
                          data-testid={`admin-kyc-approve-${u.vertical}-${u.id}`}
                          onClick={() => setKyc(u.id, u.vertical, "approved")}
                          style={{
                            background: "rgba(13,184,126,0.10)",
                            border: "1px solid rgba(13,184,126,0.25)",
                            color: "#0DB87E",
                            fontFamily: "DM Sans",
                            fontSize: 12,
                            fontWeight: 600,
                            borderRadius: 6,
                            padding: "6px 12px",
                            cursor: "pointer",
                          }}
                        >
                          Aprovar
                        </button>
                        <button
                          data-testid={`admin-kyc-reject-${u.vertical}-${u.id}`}
                          onClick={() => setKyc(u.id, u.vertical, "rejected")}
                          style={{
                            background: "rgba(232,64,64,0.08)",
                            border: "1px solid rgba(232,64,64,0.20)",
                            color: "#E84040",
                            fontFamily: "DM Sans",
                            fontSize: 12,
                            fontWeight: 600,
                            borderRadius: 6,
                            padding: "6px 12px",
                            cursor: "pointer",
                          }}
                        >
                          Reprovar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
