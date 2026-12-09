"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { Check, Cog, Plus } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import AdminShell from "@/components/admin/AdminShell";
import { asRecord, extractList, num, pick, str, type JsonRecord } from "@/components/admin/data";
import {
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  StatusBadge,
  TableSkeleton,
  Toast,
  apiPatch,
  errorMessage,
} from "@/components/admin/ui";

interface RefundDraft {
  order_id: string;
  amount: string;
  reason: string;
}

const EMPTY_DRAFT: RefundDraft = { order_id: "", amount: "", reason: "" };

export default function AdminRefundsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<RefundDraft>(EMPTY_DRAFT);
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const refundsQuery = useQuery({
    queryKey: ["admin", "refunds"],
    queryFn: () => apiGet<unknown>("/api/admin/refunds"),
  });

  const refunds = extractList(refundsQuery.data, "refunds", "items", "rows");
  const statuses = useMemo(
    () => Array.from(new Set(refunds.map((row) => str(pick(row, "status"))).filter(Boolean))).sort(),
    [refunds]
  );
  const filtered = statusFilter ? refunds.filter((row) => str(pick(row, "status")) === statusFilter) : refunds;

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["admin", "refunds"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "reports"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "payments"] });
  }

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "process" }) =>
      apiPatch<unknown>(`/api/admin/refunds/${id}`, { action }),
    onSuccess: () => {
      refresh();
      setNotice({ message: "Status refund berhasil diperbarui.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  const createMutation = useMutation({
    mutationFn: (payload: {
      order_id: string;
      amount: number;
      reason: string;
      action: "request";
    }) => apiPost<unknown>("/api/admin/refunds", payload),
    onSuccess: () => {
      refresh();
      setFormOpen(false);
      setDraft(EMPTY_DRAFT);
      setNotice({ message: "Permintaan refund berhasil dibuat.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(draft.amount);
    if (!draft.order_id.trim() || !(amount > 0) || !draft.reason.trim()) {
      setNotice({ message: "Order, jumlah, dan alasan wajib diisi.", tone: "error" });
      return;
    }
    createMutation.mutate({
      order_id: draft.order_id.trim(),
      amount: Math.trunc(amount),
      reason: draft.reason.trim(),
      action: "request",
    });
  }

  function requesterName(row: JsonRecord): string {
    const requester = asRecord(pick(row, "requester", "requested_by_profile"));
    return str(pick(requester, "nama", "name", "display_name", "username")) ||
      str(pick(row, "requested_by", "requestedBy")) || "-";
  }

  return (
    <AdminShell>
      <PageHeader
        title="Refund"
        description="Kelola permintaan pengembalian dana pelanggan."
        actions={
          <button className="ds-btn ds-btn-primary" onClick={() => setFormOpen(true)}>
            <Plus className="h-4 w-4" /> Buat refund
          </button>
        }
      />

      <div className="ds-card mb-5">
        <Field label="Filter status">
          <select className="ds-select max-w-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Semua status</option>
            {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
        </Field>
        <p className="ds-muted mt-3">{filtered.length} refund ditampilkan</p>
      </div>

      {refundsQuery.isPending ? <TableSkeleton rows={7} cols={8} /> : null}
      {refundsQuery.isError ? (
        <ErrorState message={errorMessage(refundsQuery.error)} onRetry={() => void refundsQuery.refetch()} />
      ) : null}

      {refundsQuery.isSuccess ? (
        <div className="ds-card overflow-x-auto">
          {filtered.length === 0 ? (
            <EmptyState message="Belum ada data refund." />
          ) : (
            <table className="ds-table">
              <thead>
                <tr>
                  <th>Pesanan</th>
                  <th>Jumlah</th>
                  <th>Alasan</th>
                  <th>Status</th>
                  <th>Diminta oleh</th>
                  <th>Diajukan</th>
                  <th>Diperbarui</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row, index) => {
                  const id = str(pick(row, "id"), String(index));
                  const status = str(pick(row, "status"), "").toUpperCase();
                  return (
                    <tr key={id}>
                      <td className="font-medium whitespace-nowrap">
                        {str(pick(row, "order_number", "orderNumber")) || str(pick(row, "order_id"), "-")}
                      </td>
                      <td className="whitespace-nowrap">{formatRupiah(num(pick(row, "amount"), 0))}</td>
                      <td className="max-w-xs truncate" title={str(pick(row, "reason"))}>
                        {str(pick(row, "reason"), "-")}
                      </td>
                      <td><StatusBadge value={status} /></td>
                      <td>{requesterName(row)}</td>
                      <td className="ds-muted whitespace-nowrap">
                        {row.created_at ? formatDate(str(row.created_at)) : "-"}
                      </td>
                      <td className="ds-muted whitespace-nowrap">
                        {row.updated_at ? formatDate(str(row.updated_at)) : "-"}
                      </td>
                      <td>
                        <div className="flex gap-2">
                          {status === "REQUESTED" ? (
                            <button
                              className="ds-btn ds-btn-primary ds-btn-sm"
                              disabled={actionMutation.isPending}
                              onClick={() => actionMutation.mutate({ id, action: "approve" })}
                            >
                              <Check className="h-3.5 w-3.5" /> Setujui
                            </button>
                          ) : null}
                          {status === "APPROVED" ? (
                            <button
                              className="ds-btn ds-btn-secondary ds-btn-sm"
                              disabled={actionMutation.isPending}
                              onClick={() => actionMutation.mutate({ id, action: "process" })}
                            >
                              <Cog className="h-3.5 w-3.5" /> Proses
                            </button>
                          ) : null}
                          {!["REQUESTED", "APPROVED"].includes(status) ? (
                            <span className="ds-muted">-</span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : null}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Buat permintaan refund"
        footer={
          <>
            <button className="ds-btn ds-btn-secondary" onClick={() => setFormOpen(false)} disabled={createMutation.isPending}>
              Batal
            </button>
            <button type="submit" form="refund-form" className="ds-btn ds-btn-primary" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Menyimpan..." : "Kirim permintaan"}
            </button>
          </>
        }
      >
        <form id="refund-form" onSubmit={handleCreate} className="space-y-4">
          <Field label="ID pesanan" hint="Salin ID atau nomor pesanan yang akan direfund.">
            <input
              className="ds-input"
              value={draft.order_id}
              onChange={(e) => setDraft({ ...draft, order_id: e.target.value })}
              placeholder="Contoh: 7f3c... atau INV-20260101-ABCDE"
              required
            />
          </Field>
          <Field label="Jumlah refund (Rp)">
            <input
              type="number"
              min={1}
              step={1}
              className="ds-input"
              value={draft.amount}
              onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
              required
            />
          </Field>
          <Field label="Alasan">
            <textarea
              className="ds-textarea"
              rows={3}
              value={draft.reason}
              onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
              placeholder="Contoh: barang rusak saat pengiriman"
              required
            />
          </Field>
        </form>
      </Modal>

      {notice ? <Toast message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} /> : null}
    </AdminShell>
  );
}
