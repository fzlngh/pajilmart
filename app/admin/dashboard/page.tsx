"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, ShoppingCart, UserPlus } from "lucide-react";
import { apiGet } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import AdminShell from "@/components/admin/AdminShell";
import {
  asRecord,
  num,
  parseReport,
  pick,
  str,
  type JsonRecord,
} from "@/components/admin/data";
import {
  EmptyState,
  ErrorState,
  PageHeader,
  StatusBadge,
  TableSkeleton,
  errorMessage,
} from "@/components/admin/ui";

const RANGES = [
  { value: "today", label: "Hari ini" },
  { value: "7d", label: "7 hari" },
  { value: "30d", label: "30 hari" },
  { value: "month", label: "Bulan ini" },
] as const;

type Range = (typeof RANGES)[number]["value"];

export default function AdminDashboardPage() {
  const [range, setRange] = useState<Range>("7d");
  const [chartType, setChartType] = useState<"line" | "bar">("line");

  const query = useQuery({
    queryKey: ["admin", "reports", range],
    queryFn: () => apiGet<unknown>(`/api/admin/reports?range=${range}`),
  });

  const report = parseReport(query.data);
  const summary = report.summary;

  const kpis = [
    { label: "Pendapatan", value: formatRupiah(summary.revenue), tone: "text-blue-700" },
    { label: "Pesanan", value: String(summary.orders), tone: "text-slate-900" },
    { label: "Pelanggan", value: String(summary.customers), tone: "text-slate-900" },
    { label: "Produk", value: String(summary.products), tone: "text-slate-900" },
    { label: "Pembayaran pending", value: String(summary.pendingPayments), tone: "text-amber-600" },
    { label: "Dibatalkan", value: String(summary.cancelled), tone: "text-red-600" },
  ];

  return (
    <AdminShell>
      <PageHeader
        title="Dashboard"
        description="Ringkasan performa toko dan aktivitas terbaru."
        actions={
          <>
            <Link href="/admin/cashiers" className="ds-btn ds-btn-secondary ds-btn-sm">
              <UserPlus className="h-4 w-4" aria-hidden="true" /> Manajemen Kasir
            </Link>
            <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
              {RANGES.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setRange(item.value)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    range === item.value
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {query.isFetching ? <span className="ds-muted">Memuat...</span> : null}
          </>
        }
      />

      {query.isPending ? <TableSkeleton rows={5} cols={4} /> : null}
      {query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : null}

      {query.isSuccess ? (
        <div className="space-y-6">
          <div className="ds-grid ds-grid-3">
            {kpis.map((kpi) => (
              <div key={kpi.label} className="ds-card">
                <p className="ds-muted text-xs uppercase tracking-wide">{kpi.label}</p>
                <p className={`ds-title mt-2 text-xl ${kpi.tone}`}>{kpi.value}</p>
              </div>
            ))}
          </div>

          <div className="ds-card">
            <div className="ds-section">
              <div>
                <h2 className="ds-title text-lg">Pendapatan per hari</h2>
                <p className="ds-muted">Total penjualan pada rentang yang dipilih</p>
              </div>
              <button
                type="button"
                className="ds-btn ds-btn-secondary ds-btn-sm"
                onClick={() => setChartType(chartType === "line" ? "bar" : "line")}
              >
                {chartType === "line" ? "Bar chart" : "Line chart"}
              </button>
            </div>
            {report.daily.length === 0 ? (
              <EmptyState message="Belum ada data pendapatan untuk rentang ini." />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {chartType === "line" ? (
                    <LineChart data={report.daily} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        width={72}
                        tickFormatter={(value: number) => formatRupiah(value)}
                      />
                      <Tooltip formatter={(value) => formatRupiah(Number(value))} />
                      <Line type="monotone" dataKey="revenue" name="Pendapatan" stroke="#2563eb" strokeWidth={2} dot={false} />
                    </LineChart>
                  ) : (
                    <BarChart data={report.daily} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        width={72}
                        tickFormatter={(value: number) => formatRupiah(value)}
                      />
                      <Tooltip formatter={(value) => formatRupiah(Number(value))} />
                      <Bar dataKey="revenue" name="Pendapatan" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="ds-grid ds-grid-2">
            <div className="ds-card">
              <div className="ds-section">
                <h2 className="ds-title text-lg">Produk terlaris</h2>
                <Link href="/admin/products" className="ds-muted text-xs hover:underline">
                  Lihat produk
                </Link>
              </div>
              {report.topProducts.length === 0 ? (
                <EmptyState message="Belum ada penjualan pada rentang ini." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="ds-table">
                    <thead>
                      <tr>
                        <th>Produk</th>
                        <th>Terjual</th>
                        <th>Pendapatan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.topProducts.map((item, index) => (
                        <tr key={`${item.name}-${index}`}>
                          <td className="font-medium">{item.name}</td>
                          <td>{item.quantity}</td>
                          <td>{formatRupiah(item.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="ds-card">
              <div className="ds-section">
                <h2 className="ds-title text-lg">Peringatan stok</h2>
                <Link href="/admin/inventory" className="ds-muted text-xs hover:underline">
                  Lihat inventaris
                </Link>
              </div>
              {report.lowStock.length === 0 ? (
                <EmptyState message="Stok semua produk dalam kondisi aman." />
              ) : (
                <div className="space-y-2">
                  {report.lowStock.slice(0, 8).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                        <span className="truncate text-sm font-medium">{item.nama}</span>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-amber-700">
                        {item.stok} tersisa
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="ds-card">
            <div className="ds-section">
              <h2 className="ds-title text-lg">Transaksi terbaru</h2>
              <Link href="/admin/orders" className="ds-muted text-xs hover:underline">
                Semua pesanan
              </Link>
            </div>
            {report.recentOrders.length === 0 ? (
              <EmptyState message="Belum ada transaksi terbaru." />
            ) : (
              <div className="overflow-x-auto">
                <table className="ds-table">
                  <thead>
                    <tr>
                      <th>No. Pesanan</th>
                      <th>Pelanggan / Kasir</th>
                      <th>Total</th>
                      <th>Status</th>
                      <th>Waktu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.recentOrders.slice(0, 10).map((row: JsonRecord, index) => (
                      <tr key={str(pick(row, "id"), String(index))}>
                        <td className="font-medium">{str(pick(row, "order_number", "orderNumber"), "-")}</td>
                        <td>
                          {str(
                            pick(row, "customer_name", "customerName") ??
                              pick(asRecord(pick(row, "customer")), "nama", "name", "display_name") ??
                              pick(row, "cashier_name", "cashierName"),
                            "-"
                          )}
                        </td>
                        <td>{formatRupiah(num(pick(row, "grand_total", "total_amount", "total"), 0))}</td>
                        <td>
                          <StatusBadge value={str(pick(row, "order_status", "status"), "-")} />
                        </td>
                        <td className="whitespace-nowrap">
                          {row.created_at ? formatDate(str(row.created_at)) : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}

      <p className="ds-muted mt-6 flex items-center gap-2 text-xs">
        <ShoppingCart className="h-3.5 w-3.5" /> Data agregat berasal dari endpoint laporan admin.
      </p>
    </AdminShell>
  );
}
