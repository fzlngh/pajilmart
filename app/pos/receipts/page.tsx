"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, PackageCheck, Printer, RefreshCw, Search } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import { useAuth } from "@/lib/auth-context";
import { canAccessArea } from "@/lib/permissions";
import PosShell from "@/components/pos/PosShell";
import ReceiptPaper from "@/components/pos/ReceiptPaper";
import {
  normalizeOrder,
  normalizeSettings,
  normalizeTransactions,
  POS_TRANSACTIONS_KEY,
  paymentStatusLabel,
} from "@/components/pos/pos-shared";

interface PickupResult {
  valid?: boolean;
  message?: string;
  order_number?: string;
  total?: number;
  status?: string;
}

function ReceiptsSkeleton() {
  return (
    <div className="space-y-3">
      <div className="ds-skeleton h-12 w-full" />
      <div className="ds-skeleton h-96 w-full max-w-md" />
    </div>
  );
}

function ReceiptsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isStaff = Boolean(user && canAccessArea(user.level, "pos"));
  const orderId = searchParams.get("order_id") ?? "";

  const [lookupToken, setLookupToken] = useState("");
  const [reprintToken, setReprintToken] = useState("");
  const [pickupCode, setPickupCode] = useState("");
  const [pickupResult, setPickupResult] = useState<PickupResult | null>(null);

  const orderQuery = useQuery({
    queryKey: ["pos", "receipt", orderId],
    queryFn: () => apiGet<unknown>(`/api/orders/${encodeURIComponent(orderId)}`),
    enabled: isStaff && Boolean(orderId),
  });

  const settingsQuery = useQuery({
    queryKey: ["admin", "settings"],
    queryFn: () => apiGet<unknown>("/api/admin/settings"),
    enabled: isStaff,
  });

  const transactionsQuery = useQuery({
    queryKey: POS_TRANSACTIONS_KEY,
    queryFn: () => apiGet<unknown>("/api/pos/transactions"),
    enabled: isStaff && !orderId,
  });

  const reprint = useMutation({
    mutationFn: () =>
      apiPost<unknown>("/api/pos/receipts/reprint", {
        order_id: orderId,
        reason: "reprint",
      }),
    onSuccess: (data) => {
      setReprintToken(normalizeOrder(data).token || "Token tidak dikembalikan server");
    },
  });

  const verifyPickup = useMutation({
    mutationFn: (token: string) =>
      apiPost<PickupResult>("/api/receipts/pickup", { token }),
    onSuccess: (data) => {
      setPickupResult(data ?? null);
      if (data?.valid) {
        setPickupCode("");
        void queryClient.invalidateQueries({ queryKey: POS_TRANSACTIONS_KEY });
      }
    },
  });

  function submitPickup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = pickupCode.trim();
    if (!token) return;
    setPickupResult(null);
    verifyPickup.mutate(token);
  }

  const settings = normalizeSettings(settingsQuery.data);
  const view = normalizeOrder(orderQuery.data);
  const order = view.order;
  const items = view.items.map((item) => ({
    name: [item.product_name, item.variant_name].filter(Boolean).join(" - ") || "Produk",
    quantity: Number(item.quantity) || 0,
    unit_price: Number(item.unit_price) || 0,
    line_total: Number(item.line_total) || (Number(item.unit_price) || 0) * (Number(item.quantity) || 0),
  }));
  const computedSubtotal = items.reduce((sum, item) => sum + item.line_total, 0);
  const subtotal = Number(order.subtotal) || computedSubtotal;
  const discount = Number(order.discount_total) || 0;
  const tax = Number(order.tax_total) || 0;
  const total = Number(order.grand_total) || Math.max(0, subtotal - discount + tax);
  const paymentStatus = order.payment_status ?? null;

  function submitLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = lookupToken.trim();
    if (token) router.push(`/receipt/${encodeURIComponent(token)}`);
  }

  return (
    <PosShell
      title="Struk"
      description={orderId ? "Pratinjau dan cetak struk transaksi." : "Cetak ulang struk transaksi terbaru."}
      actions={
        orderId ? (
          <Link href="/kasir/struk" className="ds-btn ds-btn-secondary ds-btn-sm">
            <ArrowLeft className="h-4 w-4" /> Daftar struk
          </Link>
        ) : undefined
      }
    >
      {!orderId ? (
        <section className="ds-card mb-4 p-4">
          <div className="flex items-center gap-2">
            <PackageCheck className="h-5 w-5 text-emerald-600" />
            <h2 className="ds-title text-base">Verifikasi pengambilan pesanan</h2>
          </div>
          <p className="ds-muted mt-1 text-sm">
            Masukkan kode ambil dari halaman pesanan pelanggan untuk menyelesaikan pesanan pickup.
            Pesanan harus sudah berstatus siap diambil.
          </p>
          <form onSubmit={submitPickup} className="mt-3 flex flex-wrap items-end gap-2">
            <div className="min-w-[240px] flex-1">
              <label className="ds-label" htmlFor="pickup-token">Kode ambil</label>
              <input
                id="pickup-token"
                className="ds-input font-mono uppercase"
                placeholder="Contoh: PK-1A2B3C4D"
                value={pickupCode}
                onChange={(event) => setPickupCode(event.target.value.toUpperCase())}
                autoComplete="off"
              />
            </div>
            <button
              type="submit"
              className="ds-btn ds-btn-primary"
              disabled={verifyPickup.isPending || !pickupCode.trim()}
            >
              <PackageCheck className="h-4 w-4" />
              {verifyPickup.isPending ? "Memverifikasi..." : "Verifikasi & selesaikan"}
            </button>
          </form>
          {verifyPickup.isError ? (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {verifyPickup.error instanceof Error ? verifyPickup.error.message : "Gagal memverifikasi kode ambil."}
            </p>
          ) : null}
          {pickupResult ? (
            pickupResult.valid ? (
              <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                <p className="font-semibold">
                  Pesanan {pickupResult.order_number || "-"} selesai diambil.
                </p>
                {typeof pickupResult.total === "number" ? (
                  <p>Total: {formatRupiah(pickupResult.total)}</p>
                ) : null}
              </div>
            ) : (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {pickupResult.message || "Kode pengambilan tidak valid."}
              </p>
            )
          ) : null}
        </section>
      ) : null}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <form onSubmit={submitLookup} className="flex flex-wrap items-end gap-2">
          <div>
            <label className="ds-label" htmlFor="receipt-token">Cari token struk</label>
            <input
              id="receipt-token"
              className="ds-input"
              placeholder="Masukkan token verifikasi"
              value={lookupToken}
              onChange={(event) => setLookupToken(event.target.value)}
            />
          </div>
          <button type="submit" className="ds-btn ds-btn-secondary">
            <Search className="h-4 w-4" /> Buka struk
          </button>
        </form>
      </div>

      {orderId ? (
        orderQuery.isLoading ? (
          <ReceiptsSkeleton />
        ) : orderQuery.isError || !order.id ? (
          <div className="ds-card ds-empty">
            <AlertTriangle className="mx-auto h-8 w-8 text-red-400" />
            <p className="mt-3 font-semibold">Struk tidak ditemukan</p>
            <p className="ds-muted mt-1">
              {orderQuery.error instanceof Error ? orderQuery.error.message : "Periksa kembali nomor pesanan."}
            </p>
            <Link href="/kasir/struk" className="ds-btn ds-btn-secondary ds-btn-sm mt-3">
              Kembali ke daftar
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
            <section className="ds-card p-4">
              <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
                <button type="button" className="ds-btn ds-btn-primary" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" /> Cetak
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn-secondary"
                  onClick={() => { setReprintToken(""); reprint.mutate(); }}
                  disabled={reprint.isPending}
                >
                  <RefreshCw className={`h-4 w-4 ${reprint.isPending ? "animate-spin" : ""}`} />
                  {reprint.isPending ? "Mencetak ulang..." : "Cetak Ulang"}
                </button>
                <span className={paymentStatus === "PAID" ? "ds-badge ds-badge-green" : "ds-badge ds-badge-amber"}>
                  {paymentStatusLabel(paymentStatus)}
                </span>
              </div>

              {reprint.isError && (
                <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  {reprint.error instanceof Error ? reprint.error.message : "Gagal mencetak ulang struk."}
                </p>
              )}
              {reprintToken && (
                <div className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 print:hidden">
                  Token struk baru:{" "}
                  <Link href={`/receipt/${encodeURIComponent(reprintToken)}`} className="font-bold underline">
                    /receipt/{reprintToken}
                  </Link>
                </div>
              )}

              <ReceiptPaper
                storeName={settings.store_name}
                address={settings.address}
                phone={settings.phone}
                receiptNumber={view.receiptNumber}
                orderNumber={order.order_number || order.id}
                date={order.created_at ? formatDate(order.created_at) : "-"}
                cashierName={view.cashierName}
                items={items}
                subtotal={subtotal}
                discount={discount}
                tax={tax}
                total={total}
                paymentMethod={view.paymentMethod}
                paymentStatus={paymentStatus}
                token={view.token || reprintToken || null}
                footer={settings.receipt_footer}
              />
              <p className="ds-muted mt-3 text-center text-xs print:hidden">
                Struk hanya merupakan bukti transaksi dan tidak mengubah status pembayaran.
              </p>
            </section>

            <aside className="ds-card h-fit p-4 print:hidden">
              <h2 className="text-sm font-bold text-slate-800">Informasi transaksi</h2>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">No. Order</dt>
                  <dd className="text-right font-semibold break-all">{order.order_number || order.id}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Tanggal</dt>
                  <dd className="text-right">{order.created_at ? formatDate(order.created_at) : "-"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Kasir</dt>
                  <dd className="text-right">{view.cashierName || "-"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Status</dt>
                  <dd className="text-right font-semibold">{paymentStatusLabel(paymentStatus)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Total</dt>
                  <dd className="text-right font-bold text-emerald-700">{formatRupiah(total)}</dd>
                </div>
              </dl>
              {view.token && (
                <Link
                  href={`/receipt/${encodeURIComponent(view.token)}`}
                  className="ds-btn ds-btn-secondary ds-btn-sm mt-4 w-full"
                >
                  Buka verifikasi publik
                </Link>
              )}
            </aside>
          </div>
        )
      ) : transactionsQuery.isLoading ? (
        <ReceiptsSkeleton />
      ) : transactionsQuery.isError ? (
        <div className="ds-card ds-empty">
          <AlertTriangle className="mx-auto h-8 w-8 text-red-400" />
          <p className="mt-3 font-semibold">Gagal memuat transaksi</p>
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-sm mt-3"
            onClick={() => void transactionsQuery.refetch()}
          >
            <RefreshCw className="h-4 w-4" /> Coba lagi
          </button>
        </div>
      ) : normalizeTransactions(transactionsQuery.data).length === 0 ? (
        <div className="ds-card ds-empty">
          <Printer className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 font-semibold">Belum ada struk untuk dicetak</p>
          <p className="ds-muted mt-1">Lakukan transaksi di terminal terlebih dahulu.</p>
        </div>
      ) : (
        <div className="ds-card overflow-hidden">
          <table className="ds-table">
            <thead>
              <tr>
                <th>No. Transaksi</th>
                <th>Waktu</th>
                <th>Kasir</th>
                <th className="text-right">Total</th>
                <th>Status</th>
                <th className="text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {normalizeTransactions(transactionsQuery.data).map((tx) => (
                <tr key={tx.id || tx.order_number}>
                  <td className="whitespace-nowrap font-semibold">{tx.order_number}</td>
                  <td className="whitespace-nowrap">{tx.created_at ? formatDate(tx.created_at) : "-"}</td>
                  <td>{tx.cashier_name || "-"}</td>
                  <td className="text-right font-semibold tabular-nums">{formatRupiah(tx.grand_total)}</td>
                  <td>{paymentStatusLabel(tx.payment_status)}</td>
                  <td className="text-right">
                    <Link
                      href={`/kasir/struk?order_id=${encodeURIComponent(tx.id)}`}
                      className="ds-btn ds-btn-secondary ds-btn-sm"
                    >
                      <Printer className="h-4 w-4" /> Cetak
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PosShell>
  );
}

export default function PosReceiptsPage() {
  return (
    <Suspense fallback={<ReceiptsSkeleton />}>
      <ReceiptsContent />
    </Suspense>
  );
}
