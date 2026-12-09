"use client";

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
import { apiGet } from "@/lib/api";
import { formatRupiah } from "@/lib/calculations";
import AdminShell from "@/components/admin/AdminShell";
import { parseReport } from "@/components/admin/data";
import {
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  TableSkeleton,
  errorMessage,
} from "@/components/admin/ui";

const RANGES = [
  { value: "today", label: "Hari ini" },
  { value: "7d", label: "7 hari" },
  { value: "30d", label: "30 hari" },
  { value: "month", label: "Bulan ini" },
  { value: "custom", label: "Kustom" },
] as const;

type Range = (typeof RANGES)[number]["value"];

export default function AdminReportsPage() {
  const [range, setRange] = useState<Range>("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const path =
    range === "custom"
      ? `/api/admin/reports?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
      : `/api/admin/reports?range=${range}`;

  const query = useQuery({
    queryKey: ["admin", "reports", range, from, to],
    queryFn: () => apiGet<unknown>(path),
    enabled: range !== "custom" || Boolean(from && to),
  });

  const report = parseReport(query.data);
  const summary = report.summary;

  const cards = [
    { label: "Total pendapatan", value: formatRupiah(summary.revenue) },
    { label: "Jumlah pesanan", value: String(summary.orders) },
    {
      label: "Rata-rata pesanan (AOV)",
      value: summary.aov === null ? "Tidak tersedia" : formatRupiah(summary.aov),
    },
    {
      label: "Tingkat refund",
      value: summary.refundRate === null ? "Tidak tersedia" : `${summary.refundRate}%`,
    },
  ];

  return (
    <AdminShell>
      <PageHeader title="Laporan" description="Analisis pendapatan, kanal penjualan, dan produk terlaris." />

      <div className="ds-card mb-5">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="ds-label">Rentang</label>
            <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
              {RANGES.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setRange(item.value)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    range === item.value ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          {range === "custom" ? (
            <>
              <Field label="Dari">
                <input type="date" className="ds-input" value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="Sampai">
                <input type="date" className="ds-input" value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </>
          ) : null}
          {query.isFetching ? <span className="ds-muted pb-2">Memuat...</span> : null}
        </div>
      </div>

      {range === "custom" && !(from && to) ? (
        <div className="ds-card">
          <EmptyState message="Pilih tanggal dari dan sampai untuk melihat laporan kustom." />
        </div>
      ) : null}

      {query.isPending && query.fetchStatus !== "idle" ? <TableSkeleton rows={6} cols={4} /> : null}
      {query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : null}

      {query.isSuccess ? (
        <div className="space-y-6">
          <div className="ds-grid ds-grid-4">
            {cards.map((card) => (
              <div key={card.label} className="ds-card">
                <p className="ds-muted text-xs uppercase tracking-wide">{card.label}</p>
                <p className="ds-title mt-2 text-lg">{card.value}</p>
              </div>
            ))}
          </div>

          <div className="ds-grid ds-grid-2">
            <div className="ds-card">
              <h2 className="ds-title mb-4 text-lg">Tren pendapatan</h2>
              {report.daily.length === 0 ? (
                <EmptyState message="Tidak ada data harian." />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={report.daily} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis
                        width={72}
                        tick={{ fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(value: number) => formatRupiah(value)}
                      />
                      <Tooltip formatter={(value) => formatRupiah(Number(value))} />
                      <Line type="monotone" dataKey="revenue" name="Pendapatan" stroke="#2563eb" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="ds-card">
              <h2 className="ds-title mb-4 text-lg">Pendapatan per kanal</h2>
              {report.channels.length === 0 ? (
                <EmptyState message="Data kanal tidak tersedia." />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.channels} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="channel" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis
                        width={72}
                        tick={{ fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(value: number) => formatRupiah(value)}
                      />
                      <Tooltip formatter={(value) => formatRupiah(Number(value))} />
                      <Bar dataKey="revenue" name="Pendapatan" fill="#16a34a" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              <div className="mt-3 space-y-1">
                {report.channels.map((channel, index) => (
                  <div key={`${channel.channel}-${index}`} className="flex justify-between text-sm">
                    <span className="capitalize text-slate-600">{channel.channel}</span>
                    <span className="font-semibold">
                      {formatRupiah(channel.revenue)} <span className="ds-muted">({channel.orders} pesanan)</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="ds-card">
            <h2 className="ds-title mb-4 text-lg">Produk terlaris</h2>
            {report.topProducts.length === 0 ? (
              <EmptyState message="Belum ada penjualan pada rentang ini." />
            ) : (
              <div className="overflow-x-auto">
                <table className="ds-table">
                  <thead>
                    <tr><th>Produk</th><th>Terjual</th><th>Pendapatan</th></tr>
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
        </div>
      ) : null}
    </AdminShell>
  );
}
