"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import AdminShell from "@/components/admin/AdminShell";
import { extractList, num, pick, str, type JsonRecord } from "@/components/admin/data";
import {
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  StatusBadge,
  TableSkeleton,
  Toast,
  errorMessage,
} from "@/components/admin/ui";

export default function AdminPaymentsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const paymentsQuery = useQuery({
    queryKey: ["admin", "payments"],
    queryFn: () => apiGet<unknown>("/api/admin/payments"),
  });

  const payments = extractList(paymentsQuery.data, "payments", "items", "rows");
  const statuses = useMemo(
    () => Array.from(new Set(payments.map((row) => str(pick(row, "transaction_status", "status"))).filter(Boolean))).sort(),
    [payments]
  );
  const providers = useMemo(
    () => Array.from(new Set(payments.map((row) => str(pick(row, "provider"))).filter(Boolean))).sort(),
    [payments]
  );

  const filtered = payments.filter((row) => {
    const status = str(pick(row, "transaction_status", "status"));
    const provider = str(pick(row, "provider"));
    if (statusFilter && status !== statusFilter) return false;
    if (providerFilter && provider !== providerFilter) return false;
    return true;
  });

  const reconcileMutation = useMutation({
    mutationFn: (orderId: string) => apiPost<unknown>("/api/admin/payments", { order_id: orderId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "payments"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "reports"] });
      setNotice({ message: "Rekonsiliasi pembayaran berhasil.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  function rowLabel(row: JsonRecord): string {
    return str(pick(row, "order_number", "orderNumber")) ||
      str(pick(row, "order_id", "orderId")) ||
      "-";
  }

  return (
    <AdminShell>
      <PageHeader
        title="Pembayaran"
        description="Pantau transaksi dan rekonsiliasi pembayaran pesanan."
      />

      <div className="ds-card mb-5">
        <div className="ds-grid ds-grid-2">
          <Field label="Status transaksi">
            <select className="ds-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Semua status</option>
              {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </Field>
          <Field label="Provider">
            <select className="ds-select" value={providerFilter} onChange={(e) => setProviderFilter(e.target.value)}>
              <option value="">Semua provider</option>
              {providers.map((provider) => <option key={provider} value={provider}>{provider}</option>)}
            </select>
          </Field>
        </div>
        <p className="ds-muted mt-3">{filtered.length} transaksi ditampilkan</p>
      </div>

      {paymentsQuery.isPending ? <TableSkeleton rows={8} cols={8} /> : null}
      {paymentsQuery.isError ? (
        <ErrorState message={errorMessage(paymentsQuery.error)} onRetry={() => void paymentsQuery.refetch()} />
      ) : null}

      {paymentsQuery.isSuccess ? (
        <div className="ds-card overflow-x-auto">
          {filtered.length === 0 ? (
            <EmptyState message="Tidak ada pembayaran yang cocok dengan filter." />
          ) : (
            <table className="ds-table">
              <thead>
                <tr>
                  <th>No. Pesanan</th>
                  <th>Provider</th>
                  <th>Metode</th>
                  <th>Jumlah</th>
                  <th>Status transaksi</th>
                  <th>Dibayar pada</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row, index) => {
                  const orderId = str(pick(row, "order_id", "orderId"));
                  return (
                    <tr key={str(pick(row, "id"), String(index))}>
                      <td className="font-medium whitespace-nowrap">{rowLabel(row)}</td>
                      <td><StatusBadge value={str(pick(row, "provider"), "-")} /></td>
                      <td>{str(pick(row, "payment_method", "method"), "-")}</td>
                      <td className="whitespace-nowrap">{formatRupiah(num(pick(row, "gross_amount", "amount"), 0))}</td>
                      <td><StatusBadge value={str(pick(row, "transaction_status", "status"), "-")} /></td>
                      <td className="ds-muted whitespace-nowrap">
                        {row.paid_at ? formatDate(str(row.paid_at)) : "-"}
                      </td>
                      <td>
                        <button
                          className="ds-btn ds-btn-secondary ds-btn-sm"
                          disabled={!orderId || reconcileMutation.isPending}
                          onClick={() => reconcileMutation.mutate(orderId)}
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${reconcileMutation.isPending ? "animate-spin" : ""}`} />
                          Rekonsiliasi
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : null}

      {notice ? <Toast message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} /> : null}
    </AdminShell>
  );
}
