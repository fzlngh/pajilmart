"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import { apiGet } from "@/lib/api";
import { formatDate } from "@/lib/calculations";
import AdminShell from "@/components/admin/AdminShell";
import { asRecord, extractList, num, pick, str, type JsonRecord } from "@/components/admin/data";
import {
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  Pagination,
  TableSkeleton,
  errorMessage,
} from "@/components/admin/ui";

const PAGE_SIZE = 20;

function jsonText(value: unknown): string {
  if (value === undefined || value === null) return "-";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function actorLabel(row: JsonRecord): string {
  const actor = asRecord(pick(row, "actor", "actor_profile", "user", "profile"));
  return str(pick(actor, "nama", "name", "display_name", "username")) ||
    str(pick(row, "actor_name", "actorName", "actor_id", "actorId", "user_id")) ||
    "-";
}

export default function AdminAuditLogsPage() {
  const [entity, setEntity] = useState("");
  const [actor, setActor] = useState("");
  const [appliedEntity, setAppliedEntity] = useState("");
  const [appliedActor, setAppliedActor] = useState("");
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ["admin", "audit-logs", appliedEntity, appliedActor, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (appliedEntity) params.set("entity", appliedEntity);
      if (appliedActor) {
        params.set("actor", appliedActor);
        params.set("actor_id", appliedActor);
      }
      return apiGet<unknown>(`/api/admin/audit-logs?${params.toString()}`);
    },
  });

  const logs = extractList(query.data, "logs", "audit_logs", "items", "rows");
  const rawRecord = asRecord(query.data);
  const meta = asRecord(pick(rawRecord, "meta", "pagination"));
  const totalPages = Math.max(
    1,
    num(pick(meta, "total_pages", "totalPages", "pages"), Math.ceil(num(pick(meta, "total", "count"), logs.length) / PAGE_SIZE))
  );

  function handleFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setAppliedEntity(entity.trim());
    setAppliedActor(actor.trim());
  }

  return (
    <AdminShell>
      <PageHeader title="Audit Log" description="Jejak perubahan data dan aktivitas pengguna." />

      <div className="ds-card mb-5">
        <form onSubmit={handleFilter} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[200px] flex-1">
            <Field label="Entitas">
              <input
                className="ds-input"
                placeholder="Contoh: product, order, refund"
                value={entity}
                onChange={(e) => setEntity(e.target.value)}
              />
            </Field>
          </div>
          <div className="min-w-[200px] flex-1">
            <Field label="Actor">
              <input
                className="ds-input"
                placeholder="Nama atau ID pengguna"
                value={actor}
                onChange={(e) => setActor(e.target.value)}
              />
            </Field>
          </div>
          <button type="submit" className="ds-btn ds-btn-primary">
            <Search className="h-4 w-4" /> Terapkan filter
          </button>
          {(appliedEntity || appliedActor) ? (
            <button
              type="button"
              className="ds-btn ds-btn-secondary"
              onClick={() => {
                setEntity("");
                setActor("");
                setAppliedEntity("");
                setAppliedActor("");
                setPage(1);
              }}
            >
              Reset
            </button>
          ) : null}
        </form>
      </div>

      {query.isPending ? <TableSkeleton rows={10} cols={7} /> : null}
      {query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : null}

      {query.isSuccess ? (
        <div className="ds-card overflow-x-auto">
          {logs.length === 0 ? (
            <EmptyState message="Tidak ada aktivitas yang tercatat." />
          ) : (
            <table className="ds-table">
              <thead>
                <tr>
                  <th>Actor</th>
                  <th>Aksi</th>
                  <th>Entitas</th>
                  <th>ID entitas</th>
                  <th>Alasan</th>
                  <th>Waktu</th>
                  <th>Perubahan</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((row, index) => (
                  <tr key={str(pick(row, "id"), String(index))}>
                    <td className="font-medium">{actorLabel(row)}</td>
                    <td><span className="ds-badge ds-badge-blue">{str(pick(row, "action"), "-")}</span></td>
                    <td>{str(pick(row, "entity", "entity_type", "table_name"), "-")}</td>
                    <td className="ds-muted max-w-[180px] truncate" title={str(pick(row, "entity_id"))}>
                      {str(pick(row, "entity_id", "record_id"), "-")}
                    </td>
                    <td className="max-w-[220px] truncate" title={str(pick(row, "reason"))}>
                      {str(pick(row, "reason"), "-")}
                    </td>
                    <td className="ds-muted whitespace-nowrap">
                      {row.created_at ? formatDate(str(row.created_at)) : "-"}
                    </td>
                    <td>
                      <details className="cursor-pointer">
                        <summary className="text-xs font-semibold text-blue-600">Lihat before/after</summary>
                        <div className="mt-2 grid gap-2">
                          <div>
                            <p className="ds-muted text-[11px] uppercase">Sebelum</p>
                            <pre className="max-h-48 overflow-auto rounded-lg bg-slate-50 p-2 text-[11px]">
                              {jsonText(pick(row, "before", "before_data", "old_values"))}
                            </pre>
                          </div>
                          <div>
                            <p className="ds-muted text-[11px] uppercase">Sesudah</p>
                            <pre className="max-h-48 overflow-auto rounded-lg bg-slate-50 p-2 text-[11px]">
                              {jsonText(pick(row, "after", "after_data", "new_values"))}
                            </pre>
                          </div>
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Pagination page={page} totalPages={totalPages} onPage={setPage} />
        </div>
      ) : null}
    </AdminShell>
  );
}
