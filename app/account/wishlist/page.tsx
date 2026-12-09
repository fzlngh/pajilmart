"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart, Package, ShoppingCart, Trash2 } from "lucide-react";
import { apiFetch, apiGet, apiPost } from "@/lib/api";
import { formatRupiah } from "@/lib/calculations";
import { useAuth } from "@/lib/auth-context";
import { StoreHeader } from "@/components/store/StoreHeader";
import { EmptyState, ErrorBox, Notice, PageHeading, SkeletonRows } from "@/components/store/ui";
import { asArray, errorMessage, isRecord, toNumber } from "@/components/store/utils";

interface WishlistProduct {
  id: number;
  nama: string;
  harga: number;
  foto_url: string | null;
  sku: string | null;
  stok: number;
}

function extractItems(value: unknown): WishlistProduct[] {
  return asArray<unknown>(value, ["items", "data"]).flatMap((entry) => {
    if (!isRecord(entry) || !isRecord(entry.product)) return [];
    const p = entry.product;
    return [
      {
        id: toNumber(p.id ?? entry.product_id),
        nama: typeof p.nama === "string" ? p.nama : "Produk",
        harga: toNumber(p.harga),
        foto_url: typeof p.foto_url === "string" ? p.foto_url : null,
        sku: typeof p.sku === "string" ? p.sku : null,
        stok: toNumber(p.stok),
      },
    ];
  });
}

export default function WishlistPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const query = useQuery({
    queryKey: ["wishlist"],
    queryFn: () => apiGet<unknown>("/api/account/wishlist"),
    enabled: Boolean(user),
  });
  const items = extractItems(query.data);

  const removeMutation = useMutation({
    mutationFn: (productId: number) =>
      apiFetch<unknown>(`/api/account/wishlist?product_id=${productId}`, { method: "DELETE" }),
    onSuccess: async () => {
      setFeedback({ tone: "success", text: "Dihapus dari wishlist." });
      await queryClient.invalidateQueries({ queryKey: ["wishlist"] });
    },
    onError: (error: unknown) =>
      setFeedback({ tone: "error", text: errorMessage(error, "Gagal menghapus dari wishlist.") }),
    onSettled: () => setBusyId(null),
  });

  const addToCartMutation = useMutation({
    mutationFn: (productId: number) =>
      apiPost<unknown>("/api/cart/items", { product_id: productId, quantity: 1, variant_id: null }),
    onSuccess: async () => {
      setFeedback({ tone: "success", text: "Masuk keranjang." });
      await queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
    onError: (error: unknown) =>
      setFeedback({ tone: "error", text: errorMessage(error, "Gagal menambah ke keranjang.") }),
    onSettled: () => setBusyId(null),
  });

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <StoreHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <PageHeading title="Wishlist" description="Produk yang Anda simpan untuk nanti." />

        <nav className="mb-6 flex flex-wrap gap-2" aria-label="Menu akun">
          <Link href="/account/profile" className="ds-btn ds-btn-secondary ds-btn-sm">Profil</Link>
          <Link href="/account/addresses" className="ds-btn ds-btn-secondary ds-btn-sm">Alamat</Link>
        </nav>

        {feedback ? <div className="mb-4"><Notice tone={feedback.tone}>{feedback.text}</Notice></div> : null}

        {loading || query.isPending ? (
          <SkeletonRows count={3} />
        ) : query.isError ? (
          <ErrorBox message="Wishlist tidak dapat dimuat." onRetry={() => void query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState
            title="Wishlist masih kosong"
            description="Tekan ikon hati di halaman produk untuk menyimpannya di sini."
            action={<Link href="/products" className="ds-btn ds-btn-primary">Lihat produk</Link>}
          />
        ) : (
          <ul className="space-y-3">
            {items.map((item) => {
              const busy = busyId === item.id;
              const outOfStock = item.stok <= 0;
              return (
                <li key={item.id} className="ds-card flex gap-3">
                  <Link
                    href={`/products/${item.id}`}
                    className="h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100"
                    aria-label={`Lihat ${item.nama}`}
                  >
                    {item.foto_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.foto_url} alt={item.nama} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center">
                        <Package className="h-7 w-7 text-slate-400" aria-hidden="true" />
                      </div>
                    )}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link href={`/products/${item.id}`} className="block truncate text-sm font-semibold text-slate-900 hover:underline">
                      {item.nama}
                    </Link>
                    <p className="ds-muted truncate text-xs">{item.sku ?? "Produk"}</p>
                    <p className="mt-1 text-sm font-semibold text-slate-900">{formatRupiah(item.harga)}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className={`ds-badge ${outOfStock ? "ds-badge-red" : "ds-badge-green"}`}>
                        {outOfStock ? "Stok habis" : `Stok ${item.stok}`}
                      </span>
                      <button
                        type="button"
                        className="ds-btn ds-btn-primary ds-btn-sm"
                        disabled={busy || outOfStock}
                        onClick={() => {
                          setBusyId(item.id);
                          setFeedback(null);
                          addToCartMutation.mutate(item.id);
                        }}
                      >
                        <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" /> Tambah ke keranjang
                      </button>
                      <button
                        type="button"
                        className="ds-btn ds-btn-secondary ds-btn-sm text-red-600"
                        disabled={busy}
                        onClick={() => {
                          setBusyId(item.id);
                          setFeedback(null);
                          removeMutation.mutate(item.id);
                        }}
                        aria-label={`Hapus ${item.nama} dari wishlist`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Hapus
                      </button>
                    </div>
                  </div>
                  <Heart className="hidden h-5 w-5 shrink-0 fill-red-500 text-red-500 sm:block" aria-hidden="true" />
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
