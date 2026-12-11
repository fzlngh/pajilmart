"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Package, ShoppingBag, Sparkles } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { StoreSettings } from "@/lib/types";
import { StoreHeader } from "@/components/store/StoreHeader";
import { ProductCard } from "@/components/store/ProductCard";
import { ErrorBox, SkeletonGrid, EmptyState } from "@/components/store/ui";
import { asProductList, isRecord, pickString } from "@/components/store/utils";

export default function HomePage() {
  const settingsQuery = useQuery({
    queryKey: ["admin", "settings"],
    queryFn: () => apiGet<StoreSettings>("/api/admin/settings"),
    retry: false,
  });

  const productsQuery = useQuery({
    queryKey: ["products", "featured"],
    queryFn: () => apiGet<unknown>("/api/products?limit=8"),
  });

  const settings = isRecord(settingsQuery.data) ? settingsQuery.data : null;
  const storeName = pickString(settings, ["store_name", "name"]) || "Pajila";
  const address = pickString(settings, ["address"]);
  const phone = pickString(settings, ["phone"]);

  const products = asProductList(productsQuery.data).slice(0, 8);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <StoreHeader />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
        <section className="ds-card overflow-hidden bg-gradient-to-br from-blue-600 to-indigo-700 p-6 text-white sm:p-10">
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-blue-100">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Toko online
              </p>
              <h1 className="ds-title mt-3 text-3xl leading-tight sm:text-5xl">Selamat datang di {storeName}</h1>
              <p className="mt-3 text-sm leading-relaxed text-blue-50 sm:text-base">
                Belanja mudah, harga transparan, dan pesanan bisa dipantau sampai selesai. Pilih produk favorit Anda dan checkout dalam beberapa langkah.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/products" className="ds-btn ds-btn-secondary">
                  Lihat produk <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link href="/cart" className="ds-btn inline-flex items-center gap-2 border border-white/40 bg-white/10 text-white hover:bg-white/20">
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" /> Keranjang
                </Link>
              </div>
            </div>
            <div className="hidden h-32 w-32 shrink-0 items-center justify-center rounded-3xl bg-white/10 md:flex">
              <ShoppingBag className="h-14 w-14 text-white/80" aria-hidden="true" />
            </div>
          </div>
        </section>

        <section className="mt-10" aria-labelledby="featured-heading">
          <div className="ds-section">
            <div>
              <h2 id="featured-heading" className="ds-title text-xl text-slate-900 sm:text-2xl">Produk pilihan</h2>
              <p className="ds-muted mt-1">Beberapa produk terbaru yang tersedia hari ini</p>
            </div>
            <Link href="/products" className="ds-btn ds-btn-secondary ds-btn-sm">
              Semua produk <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {productsQuery.isPending ? (
            <SkeletonGrid count={8} />
          ) : productsQuery.isError ? (
            <ErrorBox
              message="Katalog belum dapat dimuat. Silakan coba lagi."
              onRetry={() => void productsQuery.refetch()}
            />
          ) : products.length === 0 ? (
            <EmptyState
              title="Belum ada produk"
              description="Produk akan muncul di sini setelah tersedia."
              action={<Package className="h-8 w-8 text-slate-400" aria-hidden="true" />}
            />
          ) : (
            <div className="ds-grid ds-grid-2 md:ds-grid-3 lg:ds-grid-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <p className="ds-title text-lg text-slate-900">{storeName}</p>
            <p className="ds-muted mt-1">Belanja online dengan pemantauan pesanan real-time.</p>
          </div>
          <div className="text-sm text-slate-600">
            {address ? <p>{address}</p> : null}
            {phone ? <p>Telepon: {phone}</p> : null}
            {!address && !phone ? <p className="ds-muted">Hubungi toko untuk informasi kontak.</p> : null}
          </div>
        </div>
      </footer>
    </div>
  );
}
