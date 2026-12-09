"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ExternalLink, Info, Wallet } from "lucide-react";
import { apiGet } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import AdminShell from "@/components/admin/AdminShell";
import { asArray, asRecord, extractList, num, pick, str, type JsonRecord } from "@/components/admin/data";
import {
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  StatusBadge,
  TableSkeleton,
} from "@/components/admin/ui";

export default function AdminSessionsPage() {
  const [cashierId, setCashierId] = useState("");
  const [submittedId, setSubmittedId] = useState("");

  const cashiersQuery = useQuery({
    queryKey: ["admin", "cashiers"],
    queryFn: () => apiGet<unknown>("/api/admin/cashiers"),
  });
  const cashiers = extractList(cashiersQuery.data, "cashiers", "users", "items", "rows");

  const sessionsQuery = useQuery({
    queryKey: ["admin", "sessions", submittedId],
    queryFn: () => apiGet<unknown>(`/api/pos/sessions?cashier_id=${encodeURIComponent(submittedId)}`),
    enabled: Boolean(submittedId),
  });

  const raw = asRecord(sessionsQuery.data);
  const list = asArray(raw).length > 0 ? asArray(raw) : extractList(sessionsQuery.data, "sessions", "items", "rows");
  const sessionRecord =
    list.find((row) => str(pick(row, "status")).toUpperCase() === "OPEN") ??
    list[0] ??
    asRecord(pick(raw, "session", "current", "data"));

  const hasSession = Object.keys(sessionRecord).length > 0;
  const sessionMovements = asArray(pick(sessionRecord, "cash_movements", "movements"));
  const topMovements = asArray(pick(raw, "cash_movements", "movements"));
  const dataMovements = asArray(pick(asRecord(raw.data), "cash_movements", "movements"));
  const movementList = sessionMovements.length > 0
    ? sessionMovements
    : topMovements.length > 0
      ? topMovements
      : dataMovements;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittedId(cashierId.trim());
  }

  return (
    <AdminShell>
      <PageHeader
        title="Sesi Kasir"
        description="Lihat sesi kasir yang sedang berjalan beserta pergerakan kasnya."
      />

      <div className="mb-5 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Endpoint sesi hanya mendukung pencarian per kasir. Masukkan atau pilih ID kasir untuk
            melihat sesi aktifnya. Untuk membuka dan menutup sesi, gunakan terminal POS.
          </p>
        </div>
      </div>

      <div className="ds-card mb-5">
        <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <Field label="ID kasir" hint="ID profil kasir dari daftar akun.">
              <input
                className="ds-input"
                placeholder="Tempel UUID kasir atau pilih dari daftar"
                value={cashierId}
                onChange={(e) => setCashierId(e.target.value)}
                required
              />
            </Field>
          </div>
          {cashiers.length > 0 ? (
            <div className="min-w-[240px] flex-1">
              <Field label="Pilih dari daftar kasir">
                <select
                  className="ds-select"
                  value=""
                  onChange={(e) => setCashierId(e.target.value)}
                >
                  <option value="">Pilih kasir...</option>
                  {cashiers.map((row, index) => (
                    <option key={str(pick(row, "id", "user_id"), String(index))} value={str(pick(row, "id", "user_id"))}>
                      {str(pick(row, "full_name", "display_name", "name", "nama"), "Kasir")} · {str(pick(row, "username"))}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          ) : null}
          <button type="submit" className="ds-btn ds-btn-primary">Lihat sesi</button>
        </form>
      </div>

      {!submittedId ? (
        <div className="ds-card">
          <EmptyState message="Masukkan ID kasir untuk melihat sesinya." />
        </div>
      ) : null}

      {sessionsQuery.isPending ? <TableSkeleton rows={6} cols={5} /> : null}
      {sessionsQuery.isError ? (
        <ErrorState message={sessionsQuery.error instanceof Error ? sessionsQuery.error.message : "Gagal memuat sesi."} onRetry={() => void sessionsQuery.refetch()} />
      ) : null}

      {sessionsQuery.isSuccess && !hasSession ? (
        <div className="ds-card">
          <EmptyState message="Tidak ada sesi yang ditemukan untuk kasir ini." />
        </div>
      ) : null}

      {sessionsQuery.isSuccess && hasSession ? (
        <div className="space-y-5">
          <div className="ds-card">
            <div className="ds-section">
              <div>
                <h2 className="ds-title text-lg">Sesi kasir</h2>
                <p className="ds-muted">
                  {str(pick(sessionRecord, "cashier_name", "cashierName")) || `Kasir ${submittedId}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge value={str(pick(sessionRecord, "status"), "-")} />
                {str(pick(sessionRecord, "status")).toUpperCase() === "OPEN" ? (
                  <Link className="ds-btn ds-btn-secondary ds-btn-sm" href="/pos/session">
                    Buka terminal POS <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                ) : null}
              </div>
            </div>

            <div className="ds-grid ds-grid-4">
              <div className="rounded-lg border border-slate-200 p-4">
                <p className="ds-muted text-xs">Kas awal</p>
                <p className="ds-title mt-1 text-lg">{formatRupiah(num(pick(sessionRecord, "opening_cash", "openingCash"), 0))}</p>
              </div>
              <div className="rounded-lg border border-slate-200 p-4">
                <p className="ds-muted text-xs">Penjualan tunai</p>
                <p className="ds-title mt-1 text-lg">{formatRupiah(num(pick(sessionRecord, "cash_sales_total", "cashSalesTotal"), 0))}</p>
              </div>
              <div className="rounded-lg border border-slate-200 p-4">
                <p className="ds-muted text-xs">Penjualan non-tunai</p>
                <p className="ds-title mt-1 text-lg">{formatRupiah(num(pick(sessionRecord, "non_cash_sales_total", "nonCashSalesTotal"), 0))}</p>
              </div>
              <div className="rounded-lg border border-slate-200 p-4">
                <p className="ds-muted text-xs">Dibuka pada</p>
                <p className="mt-1 text-sm font-semibold">
                  {sessionRecord.opened_at ? formatDate(str(sessionRecord.opened_at)) : "-"}
                </p>
              </div>
            </div>

            <div className="ds-grid ds-grid-3 mt-4">
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="ds-muted text-xs">Kas akhir diharapkan</p>
                <p className="mt-1 font-semibold">
                  {formatRupiah(num(pick(sessionRecord, "expected_closing_cash", "expectedClosingCash"), 0))}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="ds-muted text-xs">Kas akhir aktual</p>
                <p className="mt-1 font-semibold">
                  {formatRupiah(num(pick(sessionRecord, "actual_closing_cash", "actualClosingCash"), 0))}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="ds-muted text-xs">Selisih</p>
                <p className="mt-1 font-semibold">{formatRupiah(num(pick(sessionRecord, "difference"), 0))}</p>
              </div>
            </div>
          </div>

          <div className="ds-card">
            <div className="ds-section">
              <h2 className="ds-title text-lg">Pergerakan kas</h2>
              <Wallet className="h-5 w-5 text-slate-400" />
            </div>
            {movementList.length === 0 ? (
              <EmptyState message="Tidak ada pergerakan kas pada sesi ini." />
            ) : (
              <div className="overflow-x-auto">
                <table className="ds-table">
                  <thead>
                    <tr><th>Waktu</th><th>Jenis</th><th>Jumlah</th><th>Alasan</th><th>Referensi</th></tr>
                  </thead>
                  <tbody>
                    {movementList.map((row: JsonRecord, index) => (
                      <tr key={str(pick(row, "id"), String(index))}>
                        <td className="ds-muted whitespace-nowrap">
                          {row.created_at ? formatDate(str(row.created_at)) : "-"}
                        </td>
                        <td><StatusBadge value={str(pick(row, "movement_type", "type"), "-")} /></td>
                        <td>{formatRupiah(num(pick(row, "amount", "change_amount", "changeAmount"), 0))}</td>
                        <td>{str(pick(row, "reason"), "-")}</td>
                        <td className="ds-muted">{str(pick(row, "reference_id", "reference"), "-")}</td>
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
