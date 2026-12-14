"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Truck } from "lucide-react";
import PosShell from "@/components/pos/PosShell";
import { asArray, asRecord, extractList, num, pick, str } from "@/components/admin/data";
import { EmptyState, ErrorState } from "@/components/admin/ui";
import { apiGet, apiPost } from "@/lib/api";
import { estimateShippingCost, formatDate, formatRupiah } from "@/lib/calculations";
import { useAuth } from "@/lib/auth-context";
import { canAccessArea } from "@/lib/permissions";
import { POS_SESSION_KEY, normalizeSession } from "@/components/pos/pos-shared";

const SHIPPING_APPROVALS_KEY = ["pos", "shipping-approvals"] as const;

export default function PosShippingApprovalsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [distances, setDistances] = useState<Record<string, string>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const sessionQuery = useQuery({
    queryKey: POS_SESSION_KEY,
    queryFn: () => apiGet<unknown>("/api/pos/sessions"),
    enabled: Boolean(user && canAccessArea(user.level, "pos")),
    staleTime: 20_000,
    retry: 1,
  });
  const session = normalizeSession(sessionQuery.data);
  const hasOpenSession = session?.status === "OPEN";

  const approvalsQuery = useQuery({
    queryKey: SHIPPING_APPROVALS_KEY,
    queryFn: () => apiGet<unknown>("/api/pos/shipping-approvals"),
    enabled: hasOpenSession,
    refetchInterval: 30_000,
    retry: 1,
  });
  const orders = extractList(approvalsQuery.data, "items");

  const approveMutation = useMutation({
    mutationFn: ({ id, distance }: { id: string; distance: number }) =>
      apiPost<unknown>(`/api/pos/shipping-approvals/${id}`, { distance_km: distance }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: SHIPPING_APPROVALS_KEY });
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      setErrorMessage(null);
      setSuccessMessage("Pengiriman disetujui dan ongkir berhasil dihitung.");
    },
    onError: (error) => {
      setErrorMessage(error instanceof Error ? error.message : "Gagal menyetujui pengiriman.");
      setSuccessMessage(null);
    },
  });

  function approve(orderId: string) {
    const distance = Number(distances[orderId] ?? "1");
    if (!Number.isFinite(distance) || distance <= 0 || distance > 1000) {
      setErrorMessage("Jarak pengiriman harus lebih dari 0 dan maksimal 1000 km.");
      setSuccessMessage(null);
      return;
    }
    setErrorMessage(null);
    approveMutation.mutate({ id: orderId, distance });
  }

  return (
    <PosShell
      title="Persetujuan Pengiriman"
      description="Pesanan pengiriman yang menunggu persetujuan. Daftar diperbarui otomatis."
      actions={
        <button
          type="button"
          className="ds-btn ds-btn-secondary ds-btn-sm"
          onClick={() => void approvalsQuery.refetch()}
          disabled={!hasOpenSession || approvalsQuery.isFetching}
        >
          <RefreshCw className={`h-4 w-4 ${approvalsQuery.isFetching ? "animate-spin" : ""}`} />
          Muat ulang
        </button>
      }
    >
      {sessionQuery.isError ? (
        <ErrorState
          message={sessionQuery.error instanceof Error ? sessionQuery.error.message : "Gagal memuat sesi kasir."}
          onRetry={() => void sessionQuery.refetch()}
        />
      ) : null}

      {!hasOpenSession && !sessionQuery.isLoading && !sessionQuery.isError ? (
        <div className="ds-card">
          <EmptyState message="Buka sesi kasir terlebih dahulu untuk menerima dan menyetujui pesanan pengiriman." />
          <div className="mt-3 text-center">
            <Link href="/kasir/sesi" className="ds-btn ds-btn-primary ds-btn-sm">Buka sesi kasir</Link>
          </div>
        </div>
      ) : null}

      {sessionQuery.isLoading ? <div className="ds-skeleton h-32" /> : null}

      {hasOpenSession && approvalsQuery.isLoading ? (
        <div className="space-y-3">
          <div className="ds-skeleton h-48" />
          <div className="ds-skeleton h-48" />
        </div>
      ) : null}

      {hasOpenSession && approvalsQuery.isError ? (
        <ErrorState
          message={approvalsQuery.error instanceof Error ? approvalsQuery.error.message : "Gagal memuat pesanan."}
          onRetry={() => void approvalsQuery.refetch()}
        />
      ) : null}

      {errorMessage ? (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMessage}
        </p>
      ) : null}
      {successMessage ? (
        <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {successMessage}
        </p>
      ) : null}

      {hasOpenSession && !approvalsQuery.isLoading && !approvalsQuery.isError && orders.length === 0 ? (
        <section className="ds-card">
          <EmptyState message="Tidak ada pesanan pengiriman yang menunggu persetujuan." />
        </section>
      ) : null}

      {hasOpenSession ? (
        <div className="space-y-4">
          {orders.map((order) => {
            const id = str(pick(order, "id"));
            const items = asArray(pick(order, "order_items", "items"));
            const totalItems = items.reduce(
              (sum, item) => sum + num(pick(item, "quantity", "qty"), 0),
              0
            );
            const distance = Number(distances[id] ?? "1");
            const address = asRecord(pick(order, "shipping_address_snapshot"));
            const addressText = ["address_line", "city", "postal_code"]
              .map((key) => str(address[key]))
              .filter(Boolean)
              .join(", ");

            return (
              <article key={id} className="ds-card">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="ds-title text-lg">{str(pick(order, "order_number"), "Pesanan")}</h2>
                    <p className="ds-muted mt-1 text-sm">
                      Diterima {str(pick(order, "created_at")) ? formatDate(str(pick(order, "created_at"))) : "-"}
                    </p>
                  </div>
                  <span className="ds-badge ds-badge-amber">Menunggu persetujuan</span>
                </div>

                <div className="grid gap-4 py-4 md:grid-cols-2">
                  <div>
                    <h3 className="ds-label">Alamat pengiriman</h3>
                    <p className="mt-1 text-sm font-semibold">
                      {str(pick(address, "recipient_name"), "Penerima tidak tersedia")}
                      {str(pick(address, "phone")) ? ` · ${str(pick(address, "phone"))}` : ""}
                    </p>
                    <p className="ds-muted mt-1 text-sm">{addressText || "Alamat tidak tersedia"}</p>
                  </div>
                  <div>
                    <h3 className="ds-label">Item ({totalItems} barang)</h3>
                    <ul className="mt-1 space-y-1 text-sm">
                      {items.map((item, index) => (
                        <li key={str(pick(item, "id"), String(index))} className="flex justify-between gap-3">
                          <span>{str(pick(item, "product_name", "name"), "Produk")}</span>
                          <span className="ds-muted">× {num(pick(item, "quantity", "qty"), 0)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
                  <label className="w-full max-w-xs">
                    <span className="ds-label">Jarak pengiriman (km)</span>
                    <input
                      type="number"
                      min={0.1}
                      max={1000}
                      step={0.1}
                      className="ds-input"
                      value={distances[id] ?? "1"}
                      onChange={(event) =>
                        setDistances((current) => ({ ...current, [id]: event.target.value }))
                      }
                    />
                  </label>
                  <div className="min-w-[180px] flex-1 text-sm">
                    <p className="ds-muted">Perkiraan ongkir</p>
                    <p className="font-bold text-slate-900">
                      {formatRupiah(estimateShippingCost(distance, totalItems))}
                    </p>
                    <p className="ds-muted text-xs">Belum termasuk kemungkinan kupon gratis ongkir.</p>
                  </div>
                  <button
                    type="button"
                    className="ds-btn ds-btn-primary"
                    onClick={() => approve(id)}
                    disabled={approveMutation.isPending || !id}
                  >
                    <Truck className="h-4 w-4" />
                    {approveMutation.isPending ? "Menyetujui..." : "Setujui & hitung ongkir"}
                  </button>
                </div>
                <p className="ds-muted mt-3 text-sm">
                  Subtotal barang: {formatRupiah(num(pick(order, "subtotal"), 0))}
                </p>
              </article>
            );
          })}
        </div>
      ) : null}
    </PosShell>
  );
}
