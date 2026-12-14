"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Package } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import type { OrderRow } from "@/lib/types";
import { StoreHeader } from "@/components/store/StoreHeader";
import { StatusBadge } from "@/components/store/StatusBadge";
import { ErrorBox, Notice, PageHeading, SkeletonRows, EmptyState } from "@/components/store/ui";
import { asOrderList, errorMessage } from "@/components/store/utils";

const STATUS_OPTIONS = [
  { value: "", label: "Semua status" },
  { value: "PENDING_PAYMENT", label: "Menunggu pembayaran" },
  { value: "CONFIRMED", label: "Dikonfirmasi" },
  { value: "PROCESSING", label: "Diproses" },
  { value: "READY_FOR_PICKUP", label: "Siap diambil" },
  { value: "SHIPPED", label: "Dikirim" },
  { value: "DELIVERED", label: "Terkirim" },
  { value: "COMPLETED", label: "Selesai" },
  { value: "CANCELLED", label: "Dibatalkan" },
  { value: "FAILED", label: "Gagal" },
];

export default function OrdersPage() {
  const [status, setStatus] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const ordersQuery = useQuery({
    queryKey: ["orders", status],
    queryFn: () => apiGet<unknown>(`/api/orders${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  });
  const orders = asOrderList(ordersQuery.data);

  const cancelMutation = useMutation({
    mutationFn: (id: string) => apiPost<unknown>(`/api/orders/${encodeURIComponent(id)}/cancel`, {}),
  });

  async function handleCancel(order: OrderRow) {
    setBusyId(order.id);
    setActionError(null);
    try {
      await cancelMutation.mutateAsync(order.id);
      await queryClient.invalidateQueries({ queryKey: ["orders"] });
    } catch (error) {
      setActionError(errorMessage(error, "Gagal membatalkan pesanan."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <StoreHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <PageHeading
          title="Pesanan saya"
          description="Pantau status pesanan dan lanjutkan pembayaran jika diperlukan."
          action={
            <label className="block w-48">
              <span className="ds-label">Filter status</span>
              <select className="ds-select" value={status} onChange={(event) => setStatus(event.target.value)}>
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          }
        />

        {actionError ? <div className="mb-4"><Notice tone="error">{actionError}</Notice></div> : null}

        {ordersQuery.isPending ? (
          <SkeletonRows count={5} />
        ) : ordersQuery.isError ? (
          <ErrorBox message="Pesanan tidak dapat dimuat. Silakan coba lagi." onRetry={() => void ordersQuery.refetch()} />
        ) : orders.length === 0 ? (
          <EmptyState
            title="Belum ada pesanan"
            description={status ? "Tidak ada pesanan dengan status ini." : "Mulai belanja untuk membuat pesanan pertama Anda."}
            action={<Link href="/products" className="ds-btn ds-btn-primary">Lihat produk</Link>}
          />
        ) : (
          <>
            <div className="space-y-3 lg:hidden">
              {orders.map((order) => (
                <article key={order.id} className="ds-card space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{order.order_number}</p>
                      <p className="ds-muted">{formatDate(order.created_at)}</p>
                    </div>
                    <StatusBadge status={order.order_status} />
                  </div>
                  <div className="flex items-center justify-between text-sm text-slate-600">
                    <span>{order.order_items?.length ?? 0} produk</span>
                    <span className="font-bold text-slate-900">{formatRupiah(order.grand_total)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge kind="payment" status={order.payment_status} />
                    <div className="flex gap-2">
                      {["PENDING_APPROVAL", "PENDING_PAYMENT"].includes(order.order_status) ? (
                        <button type="button" className="ds-btn ds-btn-danger ds-btn-sm" onClick={() => void handleCancel(order)} disabled={busyId === order.id}>
                          {busyId === order.id ? "Membatalkan..." : "Batalkan"}
                        </button>
                      ) : null}
                      <Link href={`/orders/${encodeURIComponent(order.id)}`} className="ds-btn ds-btn-secondary ds-btn-sm">Detail <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <div className="ds-card hidden overflow-x-auto lg:block">
              <table className="ds-table">
                <thead>
                  <tr>
                    <th>No. pesanan</th>
                    <th>Tanggal</th>
                    <th>Item</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th>Pembayaran</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => (
                    <tr key={order.id}>
                      <td className="font-semibold text-slate-900">{order.order_number}</td>
                      <td className="whitespace-nowrap text-slate-600">{formatDate(order.created_at)}</td>
                      <td className="text-slate-600">{order.order_items?.length ?? 0} <Package className="inline h-3.5 w-3.5" aria-hidden="true" /></td>
                      <td className="font-semibold text-slate-900">{formatRupiah(order.grand_total)}</td>
                      <td><StatusBadge status={order.order_status} /></td>
                      <td><StatusBadge kind="payment" status={order.payment_status} /></td>
                      <td>
                        <div className="flex items-center gap-2">
                          <Link href={`/orders/${encodeURIComponent(order.id)}`} className="ds-btn ds-btn-secondary ds-btn-sm">Detail</Link>
                          {["PENDING_APPROVAL", "PENDING_PAYMENT"].includes(order.order_status) ? (
                            <button type="button" className="ds-btn ds-btn-danger ds-btn-sm" onClick={() => void handleCancel(order)} disabled={busyId === order.id}>
                              {busyId === order.id ? "..." : "Batalkan"}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
