"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Printer, RefreshCw, ReceiptText } from "lucide-react";
import { apiGet } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import { useAuth } from "@/lib/auth-context";
import { canAccessArea } from "@/lib/permissions";
import PosShell from "@/components/pos/PosShell";
import {
  normalizeTransactions,
  paymentMethodLabel,
  paymentStatusClass,
  paymentStatusLabel,
  POS_TRANSACTIONS_KEY,
} from "@/components/pos/pos-shared";

const STATUS_OPTIONS = [
  { value: "ALL", label: "Semua status" },
  { value: "PAID", label: "Lunas" },
  { value: "PENDING", label: "Menunggu" },
  { value: "EXPIRED", label: "Kedaluwarsa" },
  { value: "FAILED", label: "Gagal" },
  { value: "CANCELLED", label: "Dibatalkan" },
  { value: "REFUNDED", label: "Dikembalikan" },
];

export default function PosTransactionsPage() {
  const { user } = useAuth();
  const isStaff = Boolean(user && canAccessArea(user.level, "pos"));
  const [date, setDate] = useState("");
  const [status, setStatus] = useState("ALL");

  const query = useQuery({
    queryKey: POS_TRANSACTIONS_KEY,
    queryFn: () => apiGet<unknown>("/api/pos/transactions"),
    enabled: isStaff,
  });

  const transactions = useMemo(() => normalizeTransactions(query.data), [query.data]);
  const filtered = useMemo(
    () =>
      transactions.filter((tx) => {
        const matchDate = !date || tx.created_at.slice(0, 10) === date;
        const matchStatus =
          status === "ALL" || (tx.payment_status || "").toUpperCase() === status;
        return matchDate && matchStatus;
      }),
    [transactions, date, status]
  );
  const totalOmzet = filtered.reduce(
    (sum, tx) => sum + ((tx.payment_status || "").toUpperCase() === "PAID" ? tx.grand_total : 0),
    0
  );

  return (
    <PosShell
      title="Transaksi POS"
      description="Riwayat transaksi kasir dan status pembayaran terbaru."
      actions={
        <button
          type="button"
          className="ds-btn ds-btn-secondary ds-btn-sm"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          <RefreshCw className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} /> Muat ulang
        </button>
      }
    >
      <div className="ds-grid ds-grid-3 mb-4">
        <div className="ds-card p-4">
          <p className="ds-muted text-xs">Total transaksi</p>
          <p className="ds-title mt-1 text-2xl">{filtered.length}</p>
        </div>
        <div className="ds-card p-4">
          <p className="ds-muted text-xs">Omzet lunas</p>
          <p className="ds-title mt-1 text-2xl text-emerald-700">{formatRupiah(totalOmzet)}</p>
        </div>
        <div className="ds-card p-4">
          <p className="ds-muted text-xs">Filter aktif</p>
          <p className="mt-1 text-sm font-semibold text-slate-700">
            {date ? formatDate(date, false) : "Semua tanggal"}
          </p>
        </div>
      </div>

      <section className="ds-card overflow-hidden">
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
          <div>
            <label className="ds-label" htmlFor="tx-date">Tanggal</label>
            <input
              id="tx-date"
              type="date"
              className="ds-input"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          <div>
            <label className="ds-label" htmlFor="tx-status">Status pembayaran</label>
            <select
              id="tx-status"
              className="ds-select"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
          {(date || status !== "ALL") && (
            <button
              type="button"
              className="ds-btn ds-btn-secondary ds-btn-sm"
              onClick={() => { setDate(""); setStatus("ALL"); }}
            >
              Reset filter
            </button>
          )}
        </div>

        {query.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="ds-skeleton h-12 w-full" />
            ))}
          </div>
        ) : query.isError ? (
          <div className="ds-empty">
            <AlertTriangle className="mx-auto h-8 w-8 text-red-400" />
            <p className="mt-3 font-semibold">Gagal memuat transaksi</p>
            <p className="ds-muted mt-1">
              {query.error instanceof Error ? query.error.message : ""}
            </p>
            <button
              type="button"
              className="ds-btn ds-btn-secondary ds-btn-sm mt-3"
              onClick={() => void query.refetch()}
            >
              <RefreshCw className="h-4 w-4" /> Coba lagi
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="ds-empty">
            <ReceiptText className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 font-semibold">
              {transactions.length === 0 ? "Belum ada transaksi" : "Tidak ada transaksi yang cocok"}
            </p>
            <p className="ds-muted mt-1">
              {transactions.length === 0
                ? "Transaksi dari terminal kasir akan tampil di sini."
                : "Coba ubah filter tanggal atau status."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="ds-table">
              <thead>
                <tr>
                  <th>No. Transaksi</th>
                  <th>Waktu</th>
                  <th>Kasir</th>
                  <th className="text-center">Item</th>
                  <th className="text-right">Total</th>
                  <th>Metode</th>
                  <th>Status</th>
                  <th className="text-right">Struk</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((tx) => (
                  <tr key={tx.id || tx.order_number}>
                    <td className="whitespace-nowrap font-semibold text-slate-800">
                      {tx.order_number}
                    </td>
                    <td className="whitespace-nowrap text-slate-600">
                      {tx.created_at ? formatDate(tx.created_at) : "-"}
                    </td>
                    <td className="whitespace-nowrap">{tx.cashier_name || "-"}</td>
                    <td className="text-center tabular-nums">{tx.items_count}</td>
                    <td className="whitespace-nowrap text-right font-semibold tabular-nums">
                      {formatRupiah(tx.grand_total)}
                    </td>
                    <td className="whitespace-nowrap">{paymentMethodLabel(tx.payment_method)}</td>
                    <td>
                      <span className={paymentStatusClass(tx.payment_status)}>
                        {paymentStatusLabel(tx.payment_status)}
                      </span>
                    </td>
                    <td className="text-right">
                      <Link
                        href={`/pos/receipts?order_id=${encodeURIComponent(tx.id)}`}
                        className="ds-btn ds-btn-secondary ds-btn-sm"
                        aria-label={`Lihat struk ${tx.order_number}`}
                      >
                        <Printer className="h-4 w-4" /> Struk
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </PosShell>
  );
}
