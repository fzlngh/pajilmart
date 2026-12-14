"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, CreditCard, FileText, MapPin, RefreshCw, Store, Ticket } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import type { OrderItemRow, OrderRow, PaymentRow } from "@/lib/types";
import { StoreHeader } from "@/components/store/StoreHeader";
import { StatusBadge } from "@/components/store/StatusBadge";
import { ErrorBox, Notice, PageHeading, SkeletonRows } from "@/components/store/ui";
import { payOrder } from "@/components/store/payment";
import { asArray, errorMessage, isRecord, pickString, toNumber } from "@/components/store/utils";

interface OrderDetail extends OrderRow {
  receipt_token?: string | null;
  public_receipt_token?: string | null;
  receipt?: { public_token?: string; receipt_number?: string } | null;
  payments?: PaymentRow[] | null;
  payment?: PaymentRow | null;
}

function normalizeItem(entry: unknown, index: number): OrderItemRow {
  const row = isRecord(entry) ? entry : {};
  return {
    id: pickString(row, ["id"]) || `item-${index}`,
    order_id: pickString(row, ["order_id"]),
    product_id: typeof row.product_id === "number" ? row.product_id : null,
    variant_id: typeof row.variant_id === "string" ? row.variant_id : null,
    product_name: pickString(row, ["product_name", "nama", "nama_produk"]) || "Produk",
    sku: typeof row.sku === "string" ? row.sku : null,
    variant_name: typeof row.variant_name === "string" ? row.variant_name : null,
    quantity: toNumber(row.quantity),
    unit_price: toNumber(row.unit_price),
    discount_total: toNumber(row.discount_total),
    line_total: toNumber(row.line_total ?? toNumber(row.unit_price) * toNumber(row.quantity)),
  };
}

function extractOrder(value: unknown): OrderDetail | null {
  if (!isRecord(value)) return null;
  const base = isRecord(value.order) ? value.order : value;
  if (base.id === undefined || base.id === null) return null;
  const rawItems = asArray<unknown>(base.order_items ?? value.items, ["items", "order_items"]);
  const payments = asArray<PaymentRow>(base.payments ?? value.payments, ["items", "payments"]);
  const payment = isRecord(base.payment) ? (base.payment as unknown as PaymentRow) : isRecord(value.payment) ? (value.payment as unknown as PaymentRow) : payments[0] ?? null;
  const receipt = isRecord(base.receipt) ? base.receipt : isRecord(value.receipt) ? value.receipt : null;
  const address = base.shipping_address_snapshot;

  return {
    id: String(base.id),
    order_number: pickString(base, ["order_number", "nomor_pesanan"]) || "-",
    customer_id: typeof base.customer_id === "string" ? base.customer_id : null,
    cashier_id: typeof base.cashier_id === "string" ? base.cashier_id : null,
    cashier_session_id: typeof base.cashier_session_id === "string" ? base.cashier_session_id : null,
    channel: (typeof base.channel === "string" ? base.channel : "online") as OrderRow["channel"],
    fulfillment_type: base.fulfillment_type === "delivery" ? "delivery" : "pickup",
    shipping_address_snapshot: isRecord(address) ? address : null,
    subtotal: toNumber(base.subtotal),
    discount_total: toNumber(base.discount_total ?? base.discount),
    tax_total: toNumber(base.tax_total),
    shipping_cost: toNumber(base.shipping_cost),
    service_fee: toNumber(base.service_fee),
    grand_total: toNumber(base.grand_total ?? base.total),
    order_status: (typeof base.order_status === "string" ? base.order_status : "PENDING_PAYMENT") as OrderRow["order_status"],
    payment_status: (typeof base.payment_status === "string" ? base.payment_status : "PENDING") as OrderRow["payment_status"],
    pickup_token: typeof base.pickup_token === "string" ? base.pickup_token : null,
    idempotency_key: typeof base.idempotency_key === "string" ? base.idempotency_key : null,
    notes: typeof base.notes === "string" ? base.notes : null,
    created_at: pickString(base, ["created_at"]) || new Date().toISOString(),
    updated_at: pickString(base, ["updated_at"]) || pickString(base, ["created_at"]) || new Date().toISOString(),
    order_items: rawItems.map(normalizeItem),
    receipt_token: typeof base.receipt_token === "string" ? base.receipt_token : typeof value.receipt_token === "string" ? value.receipt_token : null,
    public_receipt_token: typeof base.public_receipt_token === "string" ? base.public_receipt_token : null,
    receipt,
    payments,
    payment,
  };
}

function timeline(order: OrderDetail): Array<{ label: string; done: boolean; note?: string }> {
  const cancelled = order.order_status === "CANCELLED" || order.order_status === "FAILED";
  const paid =
    order.payment_status === "PAID" ||
    ["CONFIRMED", "PROCESSING", "READY_FOR_PICKUP", "SHIPPED", "DELIVERED", "COMPLETED"].includes(order.order_status);
  const processing = ["PROCESSING", "READY_FOR_PICKUP", "SHIPPED", "DELIVERED", "COMPLETED"].includes(order.order_status);
  const finished = ["DELIVERED", "COMPLETED"].includes(order.order_status);
  const awaitingApproval = order.order_status === "PENDING_APPROVAL";
  return [
    { label: "Pesanan dibuat", done: true, note: formatDate(order.created_at) },
    {
      label: awaitingApproval
        ? "Menunggu persetujuan ongkir"
        : cancelled
          ? "Pesanan dibatalkan"
          : "Pembayaran diterima",
      done: cancelled || paid,
      note: awaitingApproval ? "Admin sedang menetapkan ongkos kirim." : undefined,
    },
    { label: order.fulfillment_type === "pickup" ? "Disiapkan toko" : "Dikirim", done: processing },
    { label: order.fulfillment_type === "pickup" ? "Siap diambil" : "Dikonfirmasi diterima", done: finished },
  ];
}

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id ?? "";
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [cancelConfirm, setCancelConfirm] = useState(false);

  const orderQuery = useQuery({
    queryKey: ["order", orderId],
    queryFn: () => apiGet<unknown>(`/api/orders/${encodeURIComponent(orderId)}`),
    enabled: Boolean(orderId),
  });
  const order = extractOrder(orderQuery.data);

  const cancelMutation = useMutation({
    mutationFn: () => apiPost<unknown>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {}),
  });
  const confirmDeliveryMutation = useMutation({
    mutationFn: () => apiPost<unknown>(`/api/orders/${encodeURIComponent(orderId)}/confirm-delivery`, {}),
  });

  async function handleRefresh() {
    setFeedback(null);
    const result = await orderQuery.refetch();
    setFeedback(
      result.isError
        ? { tone: "error", text: "Gagal memeriksa status pembayaran." }
        : { tone: "success", text: "Status pesanan berhasil diperbarui." }
    );
  }

  async function handlePay() {
    setPaying(true);
    setFeedback(null);
    try {
      await payOrder(orderId);
    } catch (error) {
      setFeedback({ tone: "error", text: errorMessage(error, "Pembayaran gagal. Silakan coba lagi.") });
    } finally {
      setPaying(false);
    }
  }

  async function handleCancel() {
    setBusy(true);
    setFeedback(null);
    try {
      await cancelMutation.mutateAsync();
      await queryClient.invalidateQueries({ queryKey: ["orders"] });
      await orderQuery.refetch();
      setCancelConfirm(false);
      setFeedback({ tone: "success", text: "Pesanan berhasil dibatalkan." });
    } catch (error) {
      setFeedback({ tone: "error", text: errorMessage(error, "Gagal membatalkan pesanan.") });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelivery() {
    setBusy(true);
    setFeedback(null);
    try {
      await confirmDeliveryMutation.mutateAsync();
      await queryClient.invalidateQueries({ queryKey: ["orders"] });
      await orderQuery.refetch();
      setFeedback({ tone: "success", text: "Penerimaan paket berhasil dikonfirmasi. Pesanan selesai." });
    } catch (error) {
      setFeedback({ tone: "error", text: errorMessage(error, "Gagal mengonfirmasi penerimaan paket.") });
    } finally {
      setBusy(false);
    }
  }

  if (orderQuery.isPending) {
    return (
      <div className="min-h-screen bg-slate-50">
        <StoreHeader />
        <main className="mx-auto max-w-5xl px-4 py-8"><SkeletonRows count={6} /></main>
      </div>
    );
  }

  if (orderQuery.isError || !order) {
    return (
      <div className="min-h-screen bg-slate-50">
        <StoreHeader />
        <main className="mx-auto max-w-3xl px-4 py-10">
          <ErrorBox message="Detail pesanan tidak dapat dimuat." onRetry={() => void orderQuery.refetch()} />
          <div className="mt-4 text-center"><Link href="/orders" className="ds-btn ds-btn-secondary">Kembali ke pesanan</Link></div>
        </main>
      </div>
    );
  }

  const receiptToken =
    order.receipt_token ||
    order.public_receipt_token ||
    (isRecord(order.receipt) ? pickString(order.receipt, ["public_token"]) : "");
  const paymentInfo = order.payment;
  const canPay = order.order_status === "PENDING_PAYMENT" && order.payment_status === "PENDING";
  const showPickupToken =
    order.fulfillment_type === "pickup" &&
    Boolean(order.pickup_token) &&
    order.order_status === "READY_FOR_PICKUP";
  const address = order.shipping_address_snapshot;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <StoreHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Link href="/orders" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali ke pesanan
        </Link>
        <PageHeading
          title={`Pesanan ${order.order_number}`}
          description={`Dibuat ${formatDate(order.created_at)}`}
          action={<div className="flex flex-wrap gap-2"><StatusBadge status={order.order_status} /><StatusBadge kind="payment" status={order.payment_status} /></div>}
        />

        {feedback ? <div className="mb-4"><Notice tone={feedback.tone}>{feedback.text}</Notice></div> : null}
        {order.order_status === "PENDING_APPROVAL" ? (
          <div className="mb-4">
            <Notice tone="info">
              Pesanan sedang menunggu persetujuan ongkos kirim dari admin. Ongkir dan total final akan tampil di sini setelah disetujui, lalu pembayaran dapat dilakukan.
            </Notice>
          </div>
        ) : null}

        <div className="ds-grid gap-6 lg:ds-grid-2">
          <div className="space-y-5">
            <section className="ds-card">
              <h2 className="text-base font-semibold text-slate-900">Produk dipesan</h2>
              <div className="mt-3 space-y-3">
                {(order.order_items ?? []).map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800">{item.product_name}</p>
                      <p className="ds-muted">{item.sku || "Produk"}{item.variant_name ? ` · ${item.variant_name}` : ""} · {item.quantity} × {formatRupiah(item.unit_price)}</p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-slate-900">{formatRupiah(item.line_total)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-1.5 border-t border-slate-200 pt-3 text-sm">
                <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{formatRupiah(order.subtotal)}</span></div>
                {order.discount_total > 0 ? <div className="flex justify-between text-green-700"><span>Diskon</span><span>-{formatRupiah(order.discount_total)}</span></div> : null}
                <div className="flex justify-between text-slate-600"><span>Pajak</span><span>{formatRupiah(order.tax_total)}</span></div>
                <div className="flex justify-between text-slate-600">
                  <span>Ongkir</span>
                  <span>
                    {order.order_status === "PENDING_APPROVAL" && order.shipping_cost <= 0
                      ? "Menunggu persetujuan"
                      : formatRupiah(order.shipping_cost)}
                  </span>
                </div>
                {order.shipping_distance_km ? (
                  <div className="flex justify-between text-slate-500"><span>Jarak pengiriman</span><span>{order.shipping_distance_km} km</span></div>
                ) : null}
                <div className="flex justify-between text-slate-600"><span>Biaya layanan</span><span>{formatRupiah(order.service_fee)}</span></div>
                <div className="flex justify-between pt-2 text-base font-bold text-slate-900"><span>Total</span><span>{formatRupiah(order.grand_total)}</span></div>
              </div>
            </section>

            <section className="ds-card">
              <h2 className="text-base font-semibold text-slate-900">Status pesanan</h2>
              <ol className="mt-4 space-y-4">
                {timeline(order).map((step, index) => (
                  <li key={step.label} className="flex gap-3">
                    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${step.done ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-400"}`}>
                      {step.done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : index + 1}
                    </span>
                    <div>
                      <p className={`text-sm font-medium ${step.done ? "text-slate-800" : "text-slate-400"}`}>{step.label}</p>
                      {step.note ? <p className="ds-muted">{step.note}</p> : null}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <div className="space-y-5">
            <section className="ds-card">
              <h2 className="text-base font-semibold text-slate-900">Pemenuhan</h2>
              <p className="ds-muted mt-2 flex items-center gap-2">
                {order.fulfillment_type === "pickup" ? <Store className="h-4 w-4" aria-hidden="true" /> : <MapPin className="h-4 w-4" aria-hidden="true" />}
                {order.fulfillment_type === "pickup" ? "Ambil di toko" : "Dikirim ke alamat"}
              </p>
              {order.fulfillment_type === "delivery" && address ? (
                <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                  {["recipient_name", "phone", "address_line", "city", "postal_code"].map((key) => {
                    const value = isRecord(address) ? address[key] : null;
                    return typeof value === "string" && value ? <p key={key}>{value}</p> : null;
                  })}
                </div>
              ) : null}
              {order.notes ? <p className="ds-muted mt-3">Catatan: {order.notes}</p> : null}
              {showPickupToken ? (
                <div className="mt-4 rounded-xl border border-dashed border-blue-300 bg-blue-50 p-4 text-center">
                  <Ticket className="mx-auto h-5 w-5 text-blue-700" aria-hidden="true" />
                  <p className="ds-muted mt-1">Kode ambil (tunjukkan ke kasir)</p>
                  <p className="mt-1 break-all font-mono text-lg font-bold tracking-wider text-blue-800">{order.pickup_token}</p>
                </div>
              ) : null}
            </section>

            <section className="ds-card">
              <h2 className="text-base font-semibold text-slate-900">Pembayaran</h2>
              <div className="mt-3 space-y-2 text-sm text-slate-600">
                <div className="flex justify-between"><span>Metode</span><span className="font-medium text-slate-800">{paymentInfo?.payment_method || (canPay ? "Menunggu pilihan" : "-")}</span></div>
                <div className="flex justify-between"><span>Provider</span><span className="font-medium text-slate-800">{paymentInfo?.provider || "-"}</span></div>
                {paymentInfo?.transaction_status ? <div className="flex justify-between"><span>Status gateway</span><span className="font-medium text-slate-800">{paymentInfo.transaction_status}</span></div> : null}
                {paymentInfo?.paid_at ? <div className="flex justify-between"><span>Dibayar</span><span className="font-medium text-slate-800">{formatDate(paymentInfo.paid_at)}</span></div> : null}
              </div>
              {canPay ? (
                <button type="button" className="ds-btn ds-btn-primary mt-4 w-full" onClick={() => void handlePay()} disabled={paying}>
                  <CreditCard className="h-4 w-4" aria-hidden="true" /> {paying ? "Membuka pembayaran..." : "Bayar sekarang"}
                </button>
              ) : null}
              <button type="button" className="ds-btn ds-btn-secondary mt-2 w-full" onClick={() => void handleRefresh()} disabled={orderQuery.isFetching}>
                <RefreshCw className={`h-4 w-4 ${orderQuery.isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> Cek status pembayaran
              </button>
            </section>

            <section className="ds-card space-y-2">
              <h2 className="text-base font-semibold text-slate-900">Dokumen & aksi</h2>
              {receiptToken ? (
                <Link href={`/receipt/${encodeURIComponent(receiptToken)}`} className="ds-btn ds-btn-secondary w-full">
                  <FileText className="h-4 w-4" aria-hidden="true" /> Lihat struk
                </Link>
              ) : null}
              {order.fulfillment_type === "delivery" &&
              order.order_status === "SHIPPED" &&
              order.payment_status === "PAID" ? (
                <button
                  type="button"
                  className="ds-btn ds-btn-primary w-full"
                  onClick={() => void handleConfirmDelivery()}
                  disabled={busy}
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  {busy ? "Memproses..." : "Paket sudah diterima"}
                </button>
              ) : null}
              {["PENDING_APPROVAL", "PENDING_PAYMENT"].includes(order.order_status) ? (
                cancelConfirm ? (
                  <div className="flex gap-2">
                    <button type="button" className="ds-btn ds-btn-danger flex-1" onClick={() => void handleCancel()} disabled={busy}>{busy ? "Membatalkan..." : "Ya, batalkan"}</button>
                    <button type="button" className="ds-btn ds-btn-secondary" onClick={() => setCancelConfirm(false)} disabled={busy}>Tidak</button>
                  </div>
                ) : (
                  <button type="button" className="ds-btn ds-btn-danger w-full" onClick={() => setCancelConfirm(true)}>Batalkan pesanan</button>
                )
              ) : null}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
