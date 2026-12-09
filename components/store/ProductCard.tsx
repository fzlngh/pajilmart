"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Package, Plus } from "lucide-react";
import { apiPost, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatRupiah } from "@/lib/calculations";
import { errorMessage, toNumber } from "@/components/store/utils";
import { Notice } from "@/components/store/ui";

export interface StoreProduct {
  id: number;
  nama: string;
  harga: number;
  stok: number;
  kategori?: string | null;
  foto_url?: string | null;
  sku?: string | null;
  description?: string | null;
  created_at?: string;
}

export function ProductCard({ product }: { product: StoreProduct }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);

  const addMutation = useMutation({
    mutationFn: () =>
      apiPost<unknown>("/api/cart/items", {
        product_id: product.id,
        quantity: 1,
        variant_id: null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["cart"] });
      setFeedback({ tone: "success", text: "Masuk keranjang" });
    },
    onError: (error: unknown) => {
      setFeedback({
        tone: "error",
        text: error instanceof ApiError && error.status === 401 ? "Silakan masuk terlebih dahulu." : errorMessage(error, "Gagal menambah ke keranjang."),
      });
    },
  });

  const stock = toNumber(product.stok);
  const outOfStock = product.stok !== undefined && product.stok !== null && stock <= 0;

  function handleAdd() {
    setFeedback(null);
    if (!user) {
      setNeedsLogin(true);
      return;
    }
    setNeedsLogin(false);
    addMutation.mutate();
  }

  return (
    <article className="ds-card flex h-full flex-col overflow-hidden p-3 sm:p-4">
      <Link href={`/products/${product.id}`} className="block" aria-label={`Lihat ${product.nama}`}>
        <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-slate-100">
          {product.foto_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={product.foto_url}
              alt={product.nama}
              loading="lazy"
              className="h-full w-full object-cover transition duration-200 hover:scale-105"
            />
          ) : (
            <Package className="h-10 w-10 text-slate-400" aria-hidden="true" />
          )}
        </div>
      </Link>

      <div className="mt-3 flex flex-1 flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-blue-700">
            {product.kategori || "Produk"}
          </span>
          {product.sku ? <span className="truncate text-[10px] text-slate-400">{product.sku}</span> : null}
        </div>
        <Link href={`/products/${product.id}`} className="line-clamp-2 text-sm font-semibold text-slate-900 hover:text-blue-700">
          {product.nama}
        </Link>
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <span className="text-base font-bold text-slate-900">{formatRupiah(toNumber(product.harga))}</span>
          <span className={`ds-badge ${outOfStock ? "ds-badge-red" : stock <= 5 ? "ds-badge-amber" : "ds-badge-green"}`}>
            {outOfStock ? "Habis" : `Stok ${stock}`}
          </span>
        </div>

        <button
          type="button"
          className="ds-btn ds-btn-primary ds-btn-sm mt-2 w-full"
          onClick={handleAdd}
          disabled={outOfStock || addMutation.isPending}
        >
          {addMutation.isPending ? (
            "Menambah..."
          ) : feedback?.tone === "success" ? (
            <><Check className="h-3.5 w-3.5" aria-hidden="true" /> Ditambahkan</>
          ) : (
            <><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Tambah ke keranjang</>
          )}
        </button>

        {needsLogin ? (
          <p className="text-xs text-amber-700">
            Silakan <Link href="/login" className="font-semibold underline">masuk</Link> untuk menambah ke keranjang.
          </p>
        ) : null}
        {feedback?.tone === "error" ? <Notice tone="error">{feedback.text}</Notice> : null}
      </div>
    </article>
  );
}
