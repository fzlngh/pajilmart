"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Eye, XCircle } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import type { OrderStatus } from "@/lib/types";
import AdminShell from "@/components/admin/AdminShell";
import { asArray, asRecord, extractList, num, pick, str, type JsonRecord } from "@/components/admin/data";
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  StatusBadge,
  TableSkeleton,
  Toast,
  errorMessage,
} from "@/components/admin/ui";

const NEXT_STATUSES: Partial<Record<OrderStatus, OrderStatus[]>> = {
  PENDING_PAYMENT: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["READY_FOR_PICKUP", "SHIPPED", "CANCELLED"],
  READY_FOR_PICKUP: ["COMPLETED", "CANCELLED"],
  SHIPPED: ["DELIVERED", "CANCELLED"],
  DELIVERED: ["COMPLETED"],
  RETURN_REQUESTED: ["PROCESSING", "RETURNED"],
};

function statusOf(row: JsonRecord): OrderStatus {
  return str(pick(row, "order_status", "status"), "PENDING_PAYMENT").toUpperCase() as OrderStatus;
}

export default function AdminOrdersPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState("");
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const ordersQuery = useQuery({
    queryKey: ["admin", "orders"],
    queryFn: () => apiGet<unknown>("/api/orders?limit=100"),
  });

  const orders = extractList(ordersQuery.data, "orders", "items", "rows");
  const filtered = useMemo(() => {
    return orders.filter((row) => {
      const status = statusOf(row);
      const channel = str(pick(row, "channel"), "").toLowerCase();
      const created = str(pick(row, "created_at", "createdAt"));
      if (statusFilter && status !== statusFilter) return false;
      if (channelFilter && channel !== channelFilter) return false;
      if (dateFrom && created && new Date(created) < new Date(dateFrom)) return false;
      if (dateTo && created && new Date(created) > new Date(`${dateTo}T23:59:59`)) return false;
      return true;
    });
  }, [orders, statusFilter, channelFilter, dateFrom, dateTo]);

  const selected = orders.find((row) => str(pick(row, "id")) === selectedId) ?? null;
  const detailQuery = useQuery({
    queryKey: ["admin", "order-detail", selectedId],
    queryFn: () => apiGet<unknown>(`/api/orders/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const detailItems = detailQuery.data
    ? asArray(pick(asRecord(detailQuery.data), "order_items", "items") ?? pick(asRecord(asRecord(detailQuery.data).data), "order_items", "items"))
    : [];
  const inlineItems = selected ? asArray(pick(selected, "order_items", "items")) : [];
  const items = inlineItems.length > 0 ? inlineItems : detailItems;

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: OrderStatus }) =>
      apiPost<unknown>(`/api/admin/orders/${id}/status`, { status }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "reports"] });
      setSelectedId(null);
      setNotice({ message: "Status pesanan berhasil diperbarui.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => apiPost<unknown>(`/api/orders/${id}/cancel`, {}),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "reports"] });
      setCancelId(null);
      setNotice({ message: "Pesanan berhasil dibatalkan.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  function openDetail(row: JsonRecord) {
    setSelectedId(str(pick(row, "id")));
    setNextStatus("");
  }

  function handleStatusUpdate() {
    if (!selected || !nextStatus) {
      setNotice({ message: "Pilih status berikutnya terlebih dahulu.", tone: "error" });
      return;
    }
    statusMutation.mutate({ id: str(pick(selected, "id")), status: nextStatus as OrderStatus });
  }

  return (
    <AdminShell>
      <PageHeader title="Pesanan" description="Semua pesanan online dan POS, lengkap dengan status pemenuhan." />

      <div className="ds-card mb-5">
        <div className="ds-grid ds-grid-4">
          <Field label="Status">
            <select className="ds-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Semua status</option>
              {[
                "PENDING_PAYMENT", "CONFIRMED", "PROCESSING", "READY_FOR_PICKUP",
                "SHIPPED", "DELIVERED", "COMPLETED", "CANCELLED", "FAILED",
                "RETURN_REQUESTED", "RETURNED",
              ].map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </Field>
          <Field label="Kanal">
            <select className="ds-select" value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)}>
              <option value="">Semua kanal</option>
              <option value="online">Online</option>
              <option value="pos">POS</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <Field label="Dari tanggal">
            <input type="date" className="ds-input" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </Field>
          <Field label="Sampai tanggal">
            <input type="date" className="ds-input" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </Field>
        </div>
        <p className="ds-muted mt-3">{filtered.length} pesanan ditampilkan</p>
      </div>

      {ordersQuery.isPending ? <TableSkeleton rows={8} cols={9} /> : null}
      {ordersQuery.isError ? (
        <ErrorState message={errorMessage(ordersQuery.error)} onRetry={() => void ordersQuery.refetch()} />
      ) : null}

      {ordersQuery.isSuccess ? (
        <div className="ds-card overflow-x-auto">
          {filtered.length === 0 ? (
            <EmptyState message="Tidak ada pesanan yang cocok dengan filter." />
          ) : (
            <table className="ds-table">
              <thead>
                <tr>
                  <th>No. Pesanan</th>
                  <th>Pelanggan / Kasir</th>
                  <th>Kanal</th>
                  <th>Pemenuhan</th>
                  <th>Total</th>
                  <th>Status pesanan</th>
                  <th>Status bayar</th>
                  <th>Waktu</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row, index) => {
                  const id = str(pick(row, "id"), String(index));
                  const status = statusOf(row);
                  return (
                    <tr key={id}>
                      <td className="font-medium whitespace-nowrap">{str(pick(row, "order_number", "orderNumber"), "-")}</td>
                      <td>
                        {str(
                          pick(row, "customer_name", "customerName") ??
                            pick(asRecord(pick(row, "customer")), "nama", "name", "display_name") ??
                            pick(row, "cashier_name", "cashierName"),
                          "-"
                        )}
                      </td>
                      <td><StatusBadge value={str(pick(row, "channel"), "-")} /></td>
                      <td>{str(pick(row, "fulfillment_type", "fulfillmentType"), "-")}</td>
                      <td className="whitespace-nowrap">
                        {formatRupiah(num(pick(row, "grand_total", "total_amount", "total"), 0))}
                      </td>
                      <td><StatusBadge value={status} /></td>
                      <td><StatusBadge value={str(pick(row, "payment_status", "paymentStatus"), "-")} /></td>
                      <td className="ds-muted whitespace-nowrap">
                        {row.created_at ? formatDate(str(row.created_at)) : "-"}
                      </td>
                      <td>
                        <div className="flex gap-2">
                          <button className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => openDetail(row)}>
                            <Eye className="h-3.5 w-3.5" /> Detail
                          </button>
                          {!["CANCELLED", "COMPLETED", "DELIVERED", "RETURNED"].includes(status) ? (
                            <button className="ds-btn ds-btn-danger ds-btn-sm" onClick={() => setCancelId(id)}>
                              <XCircle className="h-3.5 w-3.5" /> Batal
                            </button>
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
        open={Boolean(selected)}
        onClose={() => setSelectedId(null)}
        title={`Detail ${selected ? str(pick(selected, "order_number"), "pesanan") : "pesanan"}`}
        maxWidth="max-w-3xl"
        footer={
          selected && NEXT_STATUSES[statusOf(selected)]?.length ? (
            <>
              <button className="ds-btn ds-btn-secondary" onClick={() => setSelectedId(null)} disabled={statusMutation.isPending}>
                Tutup
              </button>
              <select className="ds-select max-w-xs" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                <option value="">Pilih status berikutnya</option>
                {NEXT_STATUSES[statusOf(selected)]?.map((status) => (
                  <option key={status} value={status}>{status}</option>
                ))}
              </select>
              <button className="ds-btn ds-btn-primary" onClick={handleStatusUpdate} disabled={statusMutation.isPending || !nextStatus}>
                {statusMutation.isPending ? "Menyimpan..." : "Update status"}
              </button>
            </>
          ) : (
            <button className="ds-btn ds-btn-secondary" onClick={() => setSelectedId(null)}>Tutup</button>
          )
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="ds-grid ds-grid-2">
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="ds-muted text-xs">Status pesanan</p>
                <div className="mt-1"><StatusBadge value={statusOf(selected)} /></div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="ds-muted text-xs">Status pembayaran</p>
                <div className="mt-1"><StatusBadge value={str(pick(selected, "payment_status"), "-")} /></div>
              </div>
            </div>

            {str(pick(selected, "fulfillment_type", "fulfillmentType")) === "pickup" &&
            str(pick(selected, "pickup_token", "pickupToken")) ? (
              <div className="rounded-lg border border-dashed border-blue-300 bg-blue-50 p-3 text-center text-sm">
                <p className="ds-muted text-xs">Kode ambil pelanggan</p>
                <p className="mt-1 font-mono text-lg font-bold tracking-wider text-blue-800">
                  {str(pick(selected, "pickup_token", "pickupToken"))}
                </p>
              </div>
            ) : null}

            <div>
              <h3 className="ds-title mb-2 text-sm">Item pesanan</h3>
              {detailQuery.isFetching && items.length === 0 ? (
                <div className="ds-skeleton h-16" />
              ) : items.length === 0 ? (
                <EmptyState message="Item pesanan tidak tersedia pada respons API." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="ds-table">
                    <thead>
                      <tr><th>Produk</th><th>SKU</th><th>Qty</th><th>Harga</th><th>Subtotal</th></tr>
                    </thead>
                    <tbody>
                      {items.map((item, index) => (
                        <tr key={str(pick(item, "id"), String(index))}>
                          <td className="font-medium">{str(pick(item, "product_name", "nama_produk", "name"), "-")}</td>
                          <td className="ds-muted">{str(pick(item, "sku"), "-")}</td>
                          <td>{num(pick(item, "quantity", "qty"), 0)}</td>
                          <td>{formatRupiah(num(pick(item, "unit_price", "unitPrice"), 0))}</td>
                          <td>{formatRupiah(num(pick(item, "line_total", "lineTotal"), 0))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="ml-auto max-w-xs space-y-1 rounded-lg border border-slate-200 p-4 text-sm">
              <div className="flex justify-between"><span className="ds-muted">Subtotal</span><span>{formatRupiah(num(pick(selected, "subtotal"), 0))}</span></div>
              <div className="flex justify-between"><span className="ds-muted">Diskon</span><span>-{formatRupiah(num(pick(selected, "discount_total"), 0))}</span></div>
              <div className="flex justify-between"><span className="ds-muted">Pajak</span><span>{formatRupiah(num(pick(selected, "tax_total"), 0))}</span></div>
              <div className="flex justify-between"><span className="ds-muted">Ongkir</span><span>{formatRupiah(num(pick(selected, "shipping_cost"), 0))}</span></div>
              <div className="flex justify-between"><span className="ds-muted">Biaya layanan</span><span>{formatRupiah(num(pick(selected, "service_fee"), 0))}</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-2 font-bold">
                <span>Total</span>
                <span>{formatRupiah(num(pick(selected, "grand_total", "total_amount", "total"), 0))}</span>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelId)}
        title="Batalkan pesanan"
        message="Pesanan ini akan dibatalkan. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Batalkan pesanan"
        busy={cancelMutation.isPending}
        onCancel={() => setCancelId(null)}
        onConfirm={() => cancelId && cancelMutation.mutate(cancelId)}
      />

      {notice ? <Toast message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} /> : null}
    </AdminShell>
  );
}
