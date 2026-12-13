import { useState, useEffect, useMemo } from "react";
import { Search, Filter, Ban, RefreshCw } from "lucide-react";
import { Card, PageTitle, Pill } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { supabase } from "@/lib/supabase";

interface CancellationRecord {
  id: string;
  service_type: string;
  service_id: string;
  cancelled_by: string;
  reason: string;
  eligible_for_refund: boolean;
  cancellation_fee: number;
  created_at: string;
}

const PAGE_SIZE = 10;

export default function AdminCancellationsPage() {
  const toast = useAdminToast();
  const [cancellations, setCancellations] = useState<CancellationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [page, setPage] = useState(0);

  useEffect(() => {
    const fetchCancellations = async () => {
      try {
        setLoading(true);
        const { data, error } = await supabase
          .from("cancellations")
          .select("*")
          .order("created_at", { ascending: false });

        if (error) throw error;
        if (data) setCancellations(data);
      } catch (err) {
        console.error("Erro ao carregar cancelamentos:", err);
        toast.show("Erro ao carregar logs de cancelamento.");
      } finally {
        setLoading(false);
      }
    };
    fetchCancellations();
  }, []);

  const filtered = useMemo(() => {
    return cancellations.filter((p) => {
      const matchSearch =
        p.id.toLowerCase().includes(search.toLowerCase()) ||
        p.cancelled_by.toLowerCase().includes(search.toLowerCase()) ||
        p.reason.toLowerCase().includes(search.toLowerCase());

      const matchService = serviceFilter === "all" || p.service_type === serviceFilter;

      return matchSearch && matchService;
    });
  }, [cancellations, search, serviceFilter]);

  const cancelSortExtractors = useMemo(
    () => ({
      id: (p: CancellationRecord) => p.id,
      created_at: (p: CancellationRecord) => new Date(p.created_at || 0).getTime(),
      service_type: (p: CancellationRecord) => p.service_type || "",
      cancelled_by: (p: CancellationRecord) => p.cancelled_by || "",
      reason: (p: CancellationRecord) => p.reason || "",
      cancellation_fee: (p: CancellationRecord) => Number(p.cancellation_fee || 0),
      eligible_for_refund: (p: CancellationRecord) => Boolean(p.eligible_for_refund),
    }),
    [],
  );

  const {
    sortedRows: sortedFiltered,
    sortConfig: cancelSort,
    toggleSort: toggleCancelSort,
  } = useTableSort(filtered, cancelSortExtractors, { key: "created_at", direction: "desc" }, () => setPage(0));

  const paged = sortedFiltered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(sortedFiltered.length / PAGE_SIZE));

  const formatBR = (n: number) =>
    "R$ " + n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div style={{ padding: 32 }}>
      <PageTitle sub="Auditoria de cancelamentos de serviços e multas cobradas de usuários nas verticais">
        Logs de Cancelamento
      </PageTitle>

      {/* Filter panel */}
      <Card style={{ padding: 20, marginBottom: 24, display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1, minWidth: 240 }}>
          <Search size={16} color="var(--admin-muted)" style={{ position: "absolute", left: 12, top: 12 }} />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Buscar por ID, Autor do Cancelamento ou Motivo..."
            style={{
              width: "100%",
              height: 40,
              border: "1px solid var(--admin-border)",
              borderRadius: 10,
              padding: "0 12px 0 38px",
              fontFamily: "DM Sans",
              fontSize: 14,
              outline: "none",
            }}
          />
        </div>

        <select
          value={serviceFilter}
          onChange={(e) => {
            setServiceFilter(e.target.value);
            setPage(0);
          }}
          style={{ height: 40, border: "1px solid var(--admin-border)", borderRadius: 10, padding: "0 12px", fontFamily: "DM Sans" }}
        >
          <option value="all">Todas as Verticais</option>
          <option value="mototaxi">Mototáxi</option>
          <option value="carro">Carros</option>
          <option value="diarista">Diaristas</option>
          <option value="ambulante">Ambulantes</option>
          <option value="coco">Reciclagem (Côco)</option>
        </select>
      </Card>

      {/* Cancellations Table */}
      <Card style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: "center", color: "var(--admin-muted)", fontFamily: "DM Sans" }}>
            Carregando log de cancelamentos...
          </div>
        ) : paged.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center", color: "var(--admin-muted)", fontFamily: "DM Sans" }}>
            Nenhum registro de cancelamento localizado.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead style={{ background: "var(--admin-bg)" }}>
                <tr>
                  {(
                    [
                      { key: "id", label: "ID Log", defaultDir: "asc" },
                      { key: "created_at", label: "Data", defaultDir: "desc" },
                      { key: "service_type", label: "Vertical", defaultDir: "asc" },
                      { key: "cancelled_by", label: "Autor (ID)", defaultDir: "asc" },
                      { key: "reason", label: "Motivo", defaultDir: "asc" },
                      { key: "cancellation_fee", label: "Taxa Aplicada", defaultDir: "desc" },
                      { key: "eligible_for_refund", label: "Elegível Reembolso", defaultDir: "desc" },
                    ] as const
                  ).map((col) => (
                    <SortableTableHeader
                      key={col.key}
                      label={col.label}
                      sortKey={col.key}
                      activeKey={cancelSort.key}
                      direction={cancelSort.direction}
                      onSort={(k) => toggleCancelSort(k, col.defaultDir)}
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
                </tr>
              </thead>
              <tbody>
                {paged.map((p) => (
                  <tr key={p.id} style={{ borderBottom: "1px solid var(--admin-border)" }}>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
                      #{p.id.slice(0, 8)}...
                    </td>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
                      {new Date(p.created_at).toLocaleString("pt-BR")}
                    </td>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 13, fontWeight: 500, textTransform: "capitalize" }}>
                      {p.service_type === "carro" ? "Carros" : p.service_type}
                    </td>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
                      #{p.cancelled_by.slice(0, 8)}...
                    </td>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)", maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {p.reason}
                    </td>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 14, fontWeight: 600, color: p.cancellation_fee > 0 ? "#E84040" : "var(--admin-subtle)" }}>
                      {formatBR(Number(p.cancellation_fee))}
                    </td>
                    <td style={{ padding: "14px 20px" }}>
                      {p.eligible_for_refund ? (
                        <Pill bg="rgba(13,184,126,0.1)" color="#0DB87E">Sim (100% Estorno)</Pill>
                      ) : (
                        <Pill bg="rgba(232,64,64,0.08)" color="#E84040">Não (Com Multa)</Pill>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 20px", borderTop: "1px solid #E2E8F0" }}>
          <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
            Total de {filtered.length} cancelamentos auditados
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              style={{ padding: "6px 12px", border: "1px solid var(--admin-border)", borderRadius: 8, cursor: "pointer", opacity: page === 0 ? 0.5 : 1 }}
            >
              Anterior
            </button>
            <span style={{ padding: "6px 12px", fontFamily: "DM Sans", fontSize: 13 }}>
              Página {page + 1} de {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              style={{ padding: "6px 12px", border: "1px solid var(--admin-border)", borderRadius: 8, cursor: "pointer", opacity: page >= totalPages - 1 ? 0.5 : 1 }}
            >
              Próxima
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}
