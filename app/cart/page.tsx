"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Package, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { apiFetch, apiGet } from "@/lib/api";
import { formatRupiah } from "@/lib/calculations";
import { StoreHeader } from "@/components/store/StoreHeader";
import { ErrorBox, Notice, PageHeading, SkeletonRows } from "@/components/store/ui";
import { asArray, errorMessage, isRecord, pickString, toNumber } from "@/components/store/utils";

interface CartLine {
  id: string;
  product_id: number;
  variant_id: string | null;
  quantity: number;
  name: string;
  sku: string;
  foto_url: string | null;
  unitPrice: number;
  variantName: string;
}

interface CartView {
  lines: CartLine[];
  subtotal: number;
}

function extractCart(value: unknown): CartView {
  const envelope = isRecord(value) ? value : {};
  const rawItems = asArray<unknown>(value, ["items", "cart_items", "data"]);
  const lines = rawItems.map((entry) => {
    const row = isRecord(entry) ? entry : {};
    const product = isRecord(row.product) ? row.product : {};
    const variant = isRecord(row.variant) ? row.variant : {};
    return {
      id: pickString(row, ["id"]),
      product_id: toNumber(row.product_id ?? product.id),
      variant_id: typeof row.variant_id === "string" ? row.variant_id : null,
      quantity: Math.max(0, toNumber(row.quantity)),
      name: pickString(row, ["nama", "product_name", "name"]) || pickString(product, ["nama", "name"]) || "Produk",
      sku: pickString(row, ["sku"]) || pickString(product, ["sku"]),
      foto_url: typeof row.foto_url === "string" ? row.foto_url : typeof product.foto_url === "string" ? product.foto_url : null,
      unitPrice: toNumber(row.unit_price ?? row.harga ?? product.harga ?? product.price),
      variantName: pickString(row, ["variant_name"]) || pickString(variant, ["name"]),
    };
  });
  const computed = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const rawSubtotal = envelope.subtotal ?? envelope.total ?? envelope.sub_total;
  return {
    lines,
    subtotal: rawSubtotal !== undefined ? toNumber(rawSubtotal) : computed,
  };
}

export default function CartPage() {
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const cartQuery = useQuery({
    queryKey: ["cart"],
    queryFn: () => apiGet<unknown>("/api/cart"),
  });
  const cart = extractCart(cartQuery.data);

  async function runAction(id: string, action: () => Promise<unknown>, successMessage: string) {
    setBusyId(id);
    setActionError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ["cart"] });
    } catch (error) {
      setActionError(errorMessage(error, successMessage));
    } finally {
      setBusyId(null);
    }
  }

  const updateMutation = useMutation({
    mutationFn: ({ id, quantity }: { id: string; quantity: number }) =>
      apiFetch<unknown>(`/api/cart/items/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity }),
      }),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<unknown>(`/api/cart/items/${encodeURIComponent(id)}`, { method: "DELETE" }),
  });

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <StoreHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <PageHeading
          title="Keranjang belanja"
          description="Periksa produk sebelum melanjutkan ke pembayaran."
          action={<Link href="/products" className="ds-btn ds-btn-secondary ds-btn-sm">Lanjut belanja</Link>}
        />

        {actionError ? <div className="mb-4"><Notice tone="error">{actionError}</Notice></div> : null}

        {cartQuery.isPending ? (
          <SkeletonRows count={4} />
        ) : cartQuery.isError ? (
          <ErrorBox message="Keranjang tidak dapat dimuat. Silakan coba lagi." onRetry={() => void cartQuery.refetch()} />
        ) : cart.lines.length === 0 ? (
          <div className="ds-card ds-empty">
            <ShoppingBag className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
            <p className="mt-3 text-base font-semibold text-slate-700">Keranjang masih kosong</p>
            <p className="mt-1 text-sm">Tambahkan produk dari katalog untuk mulai belanja.</p>
            <Link href="/products" className="ds-btn ds-btn-primary mt-5">Lihat produk</Link>
          </div>
        ) : (
          <div className="ds-grid gap-6 lg:ds-grid-2">
            <div className="space-y-3">
              {cart.lines.map((line) => {
                const busy = busyId === line.id;
                return (
                  <article key={line.id} className="ds-card flex gap-3">
                    <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                      {line.foto_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={line.foto_url} alt={line.name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center"><Package className="h-7 w-7 text-slate-400" aria-hidden="true" /></div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="truncate text-sm font-semibold text-slate-900">{line.name}</h2>
                          <p className="ds-muted truncate">{line.sku || "Produk"}{line.variantName ? ` · ${line.variantName}` : ""}</p>
                        </div>
                        <button
                          type="button"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                          onClick={() =>
                            void runAction(line.id, () => removeMutation.mutateAsync(line.id), "Gagal menghapus produk.")
                          }
                          disabled={busy}
                          aria-label={`Hapus ${line.name}`}
                        ><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center rounded-lg border border-slate-200">
                          <button
                            type="button"
                            className="px-2.5 py-1.5 text-slate-600 disabled:opacity-40"
                            onClick={() =>
                              void runAction(line.id, () => updateMutation.mutateAsync({ id: line.id, quantity: line.quantity - 1 }), "Gagal mengubah jumlah.")
                            }
                            disabled={busy || line.quantity <= 1}
                            aria-label="Kurangi jumlah"
                          ><Minus className="h-3.5 w-3.5" aria-hidden="true" /></button>
                          <span className="w-8 text-center text-sm font-semibold">{line.quantity}</span>
                          <button
                            type="button"
                            className="px-2.5 py-1.5 text-slate-600 disabled:opacity-40"
                            onClick={() =>
                              void runAction(line.id, () => updateMutation.mutateAsync({ id: line.id, quantity: line.quantity + 1 }), "Gagal mengubah jumlah.")
                            }
                            disabled={busy}
                            aria-label="Tambah jumlah"
                          ><Plus className="h-3.5 w-3.5" aria-hidden="true" /></button>
                        </div>
                        <span className="text-sm font-bold text-slate-900">{formatRupiah(line.unitPrice * line.quantity)}</span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <aside className="ds-card h-fit self-start lg:sticky lg:top-24">
              <h2 className="text-base font-semibold text-slate-900">Ringkasan belanja</h2>
              <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
                <span>Subtotal ({cart.lines.reduce((sum, line) => sum + line.quantity, 0)} items)</span>
                <span className="font-semibold text-slate-900">{formatRupiah(cart.subtotal)}</span>
              </div>
              <p className="ds-muted mt-3">Pajak, biaya kirim, dan diskon dihitung server saat checkout.</p>
              <Link href="/checkout" className="ds-btn ds-btn-primary mt-5 w-full">Lanjut ke checkout</Link>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
