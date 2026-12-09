"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Clock3,
  LockKeyhole,
  RefreshCw,
} from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import { useAuth } from "@/lib/auth-context";
import { canAccessArea } from "@/lib/permissions";
import PosShell from "@/components/pos/PosShell";
import {
  normalizeMovements,
  normalizeSession,
  parseRupiahInput,
  POS_SESSION_KEY,
  type CashMovement,
} from "@/components/pos/pos-shared";

export default function PosSessionPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isStaff = Boolean(user && canAccessArea(user.level, "pos"));

  const [openingCash, setOpeningCash] = useState("");
  const [openNotes, setOpenNotes] = useState("");
  const [movementType, setMovementType] = useState<"in" | "out">("in");
  const [movementAmount, setMovementAmount] = useState("");
  const [movementReason, setMovementReason] = useState("");
  const [closingCash, setClosingCash] = useState("");
  const [closeNotes, setCloseNotes] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const sessionQuery = useQuery({
    queryKey: POS_SESSION_KEY,
    queryFn: () => apiGet<unknown>("/api/pos/sessions"),
    enabled: isStaff,
    staleTime: 20_000,
    retry: 1,
  });
  const session = normalizeSession(sessionQuery.data);

  const movementsQuery = useQuery({
    queryKey: ["pos", "cash-movements", session?.id ?? "none"],
    queryFn: () =>
      apiGet<unknown>(
        `/api/pos/sessions/cash-movement?session_id=${encodeURIComponent(session?.id ?? "")}`
      ),
    enabled: isStaff && Boolean(session?.id),
    retry: 1,
  });
  const movements: CashMovement[] = useMemo(
    () => normalizeMovements(movementsQuery.data, session),
    [movementsQuery.data, session]
  );

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: POS_SESSION_KEY });
    void queryClient.invalidateQueries({ queryKey: ["pos", "cash-movements"] });
  }

  const openSession = useMutation({
    mutationFn: () =>
      apiPost<unknown>("/api/pos/sessions", {
        opening_cash: parseRupiahInput(openingCash),
        notes: openNotes.trim() || null,
      }),
    onSuccess: () => {
      setOpeningCash("");
      setOpenNotes("");
      invalidate();
    },
  });

  const addMovement = useMutation({
    mutationFn: () =>
      apiPost<unknown>("/api/pos/sessions/cash-movement", {
        session_id: session?.id ?? "",
        type: movementType,
        amount: parseRupiahInput(movementAmount),
        reason: movementReason.trim(),
      }),
    onSuccess: () => {
      setMovementAmount("");
      setMovementReason("");
      invalidate();
    },
  });

  const closeSession = useMutation({
    mutationFn: () =>
      apiPost<unknown>("/api/pos/sessions/close", {
        session_id: session?.id ?? "",
        actual_closing_cash: parseRupiahInput(closingCash),
        notes: closeNotes.trim() || null,
      }),
    onSuccess: () => {
      setClosingCash("");
      setCloseNotes("");
      setConfirmOpen(false);
      invalidate();
    },
  });

  const expected =
    session?.expected_closing_cash != null
      ? Number(session.expected_closing_cash)
      : (Number(session?.opening_cash) || 0) + (Number(session?.cash_sales_total) || 0);
  const actual = session?.actual_closing_cash != null ? Number(session.actual_closing_cash) : null;
  const difference =
    session?.difference != null
      ? Number(session.difference)
      : actual != null
        ? actual - expected
        : null;
  const previewDifference = parseRupiahInput(closingCash) - expected;

  if (sessionQuery.isLoading) {
    return (
      <PosShell title="Sesi Kasir" description="Kelola sesi dan kas shift Anda.">
        <div className="space-y-3">
          <div className="ds-skeleton h-32 w-full" />
          <div className="ds-skeleton h-64 w-full" />
        </div>
      </PosShell>
    );
  }

  if (sessionQuery.isError) {
    return (
      <PosShell title="Sesi Kasir" description="Kelola sesi dan kas shift Anda.">
        <div className="ds-card ds-empty">
          <AlertTriangle className="mx-auto h-8 w-8 text-red-400" />
          <p className="mt-3 font-semibold">Gagal memuat sesi</p>
          <p className="ds-muted mt-1">
            {sessionQuery.error instanceof Error ? sessionQuery.error.message : ""}
          </p>
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-sm mt-3"
            onClick={() => void sessionQuery.refetch()}
          >
            <RefreshCw className="h-4 w-4" /> Coba lagi
          </button>
        </div>
      </PosShell>
    );
  }

  if (!session || session.status !== "OPEN") {
    return (
      <PosShell
        title="Sesi Kasir"
        description="Buka sesi baru untuk mulai melayani transaksi."
      >
        <section className="ds-card mx-auto max-w-xl p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <LockKeyhole className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-800">Buka Sesi Baru</h2>
              <p className="ds-muted text-sm">Catat kas awal sebelum melayani pelanggan.</p>
            </div>
          </div>

          <form
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              openSession.mutate();
            }}
            className="space-y-4"
          >
            <div>
              <label className="ds-label" htmlFor="opening-cash">Kas awal (rupiah)</label>
              <input
                id="opening-cash"
                className="ds-input text-base font-semibold"
                inputMode="numeric"
                placeholder="0"
                value={openingCash}
                onChange={(event) => setOpeningCash(event.target.value.replace(/[^\d]/g, ""))}
                required
              />
              <p className="ds-muted mt-1">{formatRupiah(parseRupiahInput(openingCash))}</p>
            </div>
            <div>
              <label className="ds-label" htmlFor="open-notes">Catatan (opsional)</label>
              <textarea
                id="open-notes"
                className="ds-input min-h-[90px]"
                placeholder="Contoh: kas awal shift pagi"
                value={openNotes}
                onChange={(event) => setOpenNotes(event.target.value)}
                maxLength={300}
              />
            </div>
            {openSession.isError && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {openSession.error instanceof Error ? openSession.error.message : "Gagal membuka sesi."}
              </p>
            )}
            <button
              type="submit"
              className="ds-btn ds-btn-primary w-full py-3"
              disabled={openSession.isPending}
            >
              {openSession.isPending ? "Membuka sesi..." : "Buka Sesi"}
            </button>
          </form>
        </section>
      </PosShell>
    );
  }

  return (
    <PosShell
      title="Sesi Kasir"
      description={`Sesi dibuka ${session.opened_at ? formatDate(session.opened_at) : "-"}`}
      actions={
        <button
          type="button"
          className="ds-btn ds-btn-secondary ds-btn-sm"
          onClick={() => void sessionQuery.refetch()}
          disabled={sessionQuery.isFetching}
        >
          <RefreshCw className={`h-4 w-4 ${sessionQuery.isFetching ? "animate-spin" : ""}`} /> Muat ulang
        </button>
      }
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <span className="ds-badge ds-badge-green">
          <Clock3 className="mr-1.5 inline h-3.5 w-3.5" /> Sesi aktif
        </span>
        <span className="ds-muted text-xs">
          Kasir: {user?.nama ?? session.cashier_id}
        </span>
      </div>

      <div className="ds-grid ds-grid-2 mb-4 lg:ds-grid-4">
        {[
          { label: "Kas awal", value: Number(session.opening_cash) || 0 },
          { label: "Penjualan tunai", value: Number(session.cash_sales_total) || 0 },
          { label: "Penjualan non-tunai", value: Number(session.non_cash_sales_total) || 0 },
          { label: "Kas diharapkan", value: expected },
        ].map((card) => (
          <div key={card.label} className="ds-card p-4">
            <p className="ds-muted text-xs">{card.label}</p>
            <p className="ds-title mt-1 text-xl">{formatRupiah(card.value)}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="ds-card p-5">
          <h2 className="text-lg font-bold text-slate-800">Pergerakan Kas</h2>
          <p className="ds-muted mt-1 text-sm">Catat pemasukan atau pengeluaran kas selama sesi.</p>

          <form
            className="mt-4 space-y-3"
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              addMovement.mutate();
            }}
          >
            <div>
              <label className="ds-label" htmlFor="movement-type">Jenis</label>
              <select
                id="movement-type"
                className="ds-select"
                value={movementType}
                onChange={(event) => setMovementType(event.target.value as "in" | "out")}
              >
                <option value="in">Kas masuk (setoran / kembalian)</option>
                <option value="out">Kas keluar (pengeluaran)</option>
              </select>
            </div>
            <div>
              <label className="ds-label" htmlFor="movement-amount">Jumlah (rupiah)</label>
              <input
                id="movement-amount"
                className="ds-input"
                inputMode="numeric"
                placeholder="0"
                value={movementAmount}
                onChange={(event) => setMovementAmount(event.target.value.replace(/[^\d]/g, ""))}
                required
              />
            </div>
            <div>
              <label className="ds-label" htmlFor="movement-reason">Alasan</label>
              <input
                id="movement-reason"
                className="ds-input"
                placeholder="Minimal 3 karakter"
                value={movementReason}
                onChange={(event) => setMovementReason(event.target.value)}
                minLength={3}
                maxLength={200}
                required
              />
            </div>
            {addMovement.isError && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {addMovement.error instanceof Error ? addMovement.error.message : "Gagal mencatat pergerakan kas."}
              </p>
            )}
            {addMovement.isSuccess && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                <CheckCircle2 className="mr-1 inline h-4 w-4" /> Pergerakan kas berhasil dicatat.
              </p>
            )}
            <button type="submit" className="ds-btn ds-btn-secondary w-full" disabled={addMovement.isPending}>
              {movementType === "in" ? <ArrowDownToLine className="h-4 w-4" /> : <ArrowUpFromLine className="h-4 w-4" />}
              {addMovement.isPending ? "Menyimpan..." : "Catat Pergerakan"}
            </button>
          </form>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <h3 className="text-sm font-bold text-slate-800">Riwayat pergerakan</h3>
            {movementsQuery.isLoading ? (
              <div className="mt-3 space-y-2">
                <div className="ds-skeleton h-10 w-full" />
                <div className="ds-skeleton h-10 w-full" />
              </div>
            ) : movements.length === 0 ? (
              <p className="ds-muted mt-3 text-sm">Belum ada pergerakan kas pada sesi ini.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {movements.map((movement) => (
                  <li key={movement.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800">
                        {movement.type === "in" ? "Kas masuk" : "Kas keluar"}
                      </p>
                      <p className="ds-muted truncate text-xs">{movement.reason || "-"}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`font-bold ${movement.type === "in" ? "text-emerald-700" : "text-red-600"}`}>
                        {movement.type === "in" ? "+" : "-"}{formatRupiah(Number(movement.amount) || 0)}
                      </p>
                      <p className="ds-muted text-xs">
                        {movement.created_at ? formatDate(movement.created_at) : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="ds-card h-fit p-5">
          <h2 className="text-lg font-bold text-slate-800">Tutup Sesi</h2>
          <p className="ds-muted mt-1 text-sm">Hitung kas aktual di akhir shift dan konfirmasi selisihnya.</p>

          <dl className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500">Kas diharapkan</dt>
              <dd className="font-semibold">{formatRupiah(expected)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Kas aktual</dt>
              <dd className="font-semibold">{actual != null ? formatRupiah(actual) : "-"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Selisih</dt>
              <dd className={difference != null && difference !== 0 ? "font-bold text-red-600" : "font-bold text-emerald-700"}>
                {difference != null ? formatRupiah(difference) : "-"}
              </dd>
            </div>
          </dl>

          <form
            className="mt-4 space-y-3"
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              setConfirmOpen(true);
            }}
          >
            <div>
              <label className="ds-label" htmlFor="closing-cash">Kas aktual (rupiah)</label>
              <input
                id="closing-cash"
                className="ds-input text-base font-semibold"
                inputMode="numeric"
                placeholder="0"
                value={closingCash}
                onChange={(event) => setClosingCash(event.target.value.replace(/[^\d]/g, ""))}
                required
              />
              <p className="ds-muted mt-1">{formatRupiah(parseRupiahInput(closingCash))}</p>
            </div>
            <div>
              <label className="ds-label" htmlFor="close-notes">Catatan penutup (opsional)</label>
              <textarea
                id="close-notes"
                className="ds-input min-h-[80px]"
                placeholder="Contoh: selisih karena kembalian"
                value={closeNotes}
                onChange={(event) => setCloseNotes(event.target.value)}
                maxLength={300}
              />
            </div>
            <button type="submit" className="ds-btn ds-btn-danger w-full py-3">
              <LockKeyhole className="h-4 w-4" /> Tutup Sesi
            </button>
          </form>

          {closeSession.isError && (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {closeSession.error instanceof Error ? closeSession.error.message : "Gagal menutup sesi."}
            </p>
          )}
          {closeSession.isSuccess && (
            <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              <CheckCircle2 className="mr-1 inline h-4 w-4" /> Sesi berhasil ditutup.
            </p>
          )}
        </section>
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <AlertTriangle className="h-8 w-8 text-amber-500" />
              <h2 className="ds-title text-lg">Konfirmasi tutup sesi</h2>
            </div>
            <p className="ds-muted mt-2 text-sm">
              Pastikan jumlah kas aktual yang Anda masukkan sudah benar. Tindakan ini tidak dapat dibatalkan.
            </p>
            <dl className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Kas diharapkan</dt>
                <dd className="font-semibold">{formatRupiah(expected)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Kas aktual</dt>
                <dd className="font-semibold">{formatRupiah(parseRupiahInput(closingCash))}</dd>
              </div>
              <div className="flex justify-between text-base">
                <dt className="font-bold">Selisih</dt>
                <dd className={previewDifference !== 0 ? "font-bold text-red-600" : "font-bold text-emerald-700"}>
                  {formatRupiah(previewDifference)}
                </dd>
              </div>
            </dl>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="ds-btn ds-btn-secondary"
                onClick={() => setConfirmOpen(false)}
                disabled={closeSession.isPending}
              >
                Batal
              </button>
              <button
                type="button"
                className="ds-btn ds-btn-danger"
                onClick={() => closeSession.mutate()}
                disabled={closeSession.isPending}
              >
                {closeSession.isPending ? "Menutup..." : "Ya, Tutup Sesi"}
              </button>
            </div>
          </div>
        </div>
      )}
    </PosShell>
  );
}
