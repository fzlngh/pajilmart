"use client";

import { PackagePlus } from "lucide-react";
import type { ProductRow } from "@/lib/types";
import { formatRupiah } from "@/lib/calculations";

interface ProductTileProps {
  product: ProductRow;
  onAdd: (product: ProductRow) => void;
  disabled?: boolean;
}

export default function ProductTile({ product, onAdd, disabled = false }: ProductTileProps) {
  const outOfStock = product.stok <= 0;
  const unavailable = disabled || outOfStock;

  return (
    <button
      type="button"
      onClick={() => onAdd(product)}
      disabled={unavailable}
      aria-label={`Tambah ${product.nama} ke keranjang`}
      className="group flex min-h-[150px] w-full flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
    >
      <div className="flex items-start gap-3">
        {product.foto_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.foto_url}
            alt=""
            className="h-14 w-14 shrink-0 rounded-xl object-cover"
          />
        ) : (
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <PackagePlus className="h-6 w-6" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold leading-snug text-slate-800">
            {product.nama}
          </p>
          <p className="ds-muted mt-0.5 truncate text-xs">
            {product.sku || product.kategori || "Produk"}
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-end justify-between gap-2">
        <div>
          <p className="text-base font-bold text-emerald-700">{formatRupiah(product.harga)}</p>
          <p className={`text-xs ${outOfStock ? "text-red-600" : "text-slate-500"}`}>
            {outOfStock ? "Stok habis" : `Stok ${product.stok}`}
          </p>
        </div>
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white transition group-hover:bg-emerald-700">
          <PackagePlus className="h-5 w-5" />
        </span>
      </div>
    </button>
  );
}
