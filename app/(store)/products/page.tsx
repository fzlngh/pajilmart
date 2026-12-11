"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { keepPreviousData } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import type { CategoryRow } from "@/lib/types";
import { StoreHeader } from "@/components/store/StoreHeader";
import { ProductCard } from "@/components/store/ProductCard";
import { ErrorBox, SkeletonGrid, EmptyState, PageHeading } from "@/components/store/ui";
import { asCategoryList, asProductList, totalFrom } from "@/components/store/utils";

const PAGE_SIZE = 12;

type SortValue = "newest" | "price_asc" | "price_desc";

export default function ProductsPage() {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [category, setCategory] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [appliedMin, setAppliedMin] = useState("");
  const [appliedMax, setAppliedMax] = useState("");
  const [sort, setSort] = useState<SortValue>("newest");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(search.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const categoryQuery = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiGet<unknown>("/api/categories"),
  });
  const categories = asCategoryList(categoryQuery.data).filter((item) => item.is_active !== false);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String((page - 1) * PAGE_SIZE));
    params.set("sort", sort);
    if (appliedSearch) params.set("q", appliedSearch);
    if (category) params.set("category_id", category);
    if (appliedMin) params.set("min_price", appliedMin);
    if (appliedMax) params.set("max_price", appliedMax);
    return params.toString();
  }, [page, sort, appliedSearch, category, appliedMin, appliedMax]);

  const productsQuery = useQuery({
    queryKey: ["products", queryString],
    queryFn: () => apiGet<unknown>(`/api/products?${queryString}`),
    placeholderData: keepPreviousData,
  });

  const products = asProductList(productsQuery.data);
  const total = totalFrom(productsQuery.data);
  const pageCount = total !== null ? Math.max(1, Math.ceil(total / PAGE_SIZE)) : null;

  function applyPrice() {
    setAppliedMin(minPrice.trim());
    setAppliedMax(maxPrice.trim());
    setPage(1);
  }

  function resetFilters() {
    setSearch("");
    setAppliedSearch("");
    setCategory("");
    setMinPrice("");
    setMaxPrice("");
    setAppliedMin("");
    setAppliedMax("");
    setSort("newest");
    setPage(1);
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <StoreHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <PageHeading title="Katalog produk" description="Cari, filter, dan pilih produk yang Anda butuhkan." />

        <div className="ds-card mb-6 space-y-4">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              setAppliedSearch(search.trim());
              setPage(1);
            }}
          >
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                className="ds-input pl-9"
                placeholder="Cari nama atau SKU produk..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Cari produk"
              />
            </div>
            <button type="submit" className="ds-btn ds-btn-primary">Cari</button>
          </form>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="ds-label">Kategori</span>
              <select
                className="ds-select"
                value={category}
                onChange={(event) => {
                  setCategory(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">Semua kategori</option>
                {categories.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="ds-label">Harga minimum</span>
              <input
                className="ds-input"
                type="number"
                min={0}
                inputMode="numeric"
                placeholder="0"
                value={minPrice}
                onChange={(event) => setMinPrice(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="ds-label">Harga maksimum</span>
              <input
                className="ds-input"
                type="number"
                min={0}
                inputMode="numeric"
                placeholder="Tidak terbatas"
                value={maxPrice}
                onChange={(event) => setMaxPrice(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="ds-label">Urutkan</span>
              <select
                className="ds-select"
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value as SortValue);
                  setPage(1);
                }}
              >
                <option value="newest">Terbaru</option>
                <option value="price_asc">Harga terendah</option>
                <option value="price_desc">Harga tertinggi</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={applyPrice}>
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" /> Terapkan harga
            </button>
            <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={resetFilters}>Reset filter</button>
            {total !== null ? <span className="ds-muted ml-auto">{total} produk ditemukan</span> : null}
          </div>
        </div>

        {productsQuery.isPending ? (
          <SkeletonGrid count={8} />
        ) : productsQuery.isError ? (
          <ErrorBox message="Produk belum dapat dimuat. Silakan coba lagi." onRetry={() => void productsQuery.refetch()} />
        ) : products.length === 0 ? (
          <EmptyState title="Produk tidak ditemukan" description="Coba ubah kata kunci atau filter Anda." action={<button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={resetFilters}>Reset filter</button>} />
        ) : (
          <>
            <div className="ds-grid ds-grid-2 md:ds-grid-3 lg:ds-grid-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
            <nav className="mt-8 flex items-center justify-center gap-3" aria-label="Paginasi produk">
              <button
                type="button"
                className="ds-btn ds-btn-secondary ds-btn-sm"
                onClick={() => setPage((value) => Math.max(1, value - 1))}
                disabled={page <= 1 || productsQuery.isFetching}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /> Sebelumnya
              </button>
              <span className="text-sm text-slate-600">
                Halaman {page}{pageCount !== null ? ` / ${pageCount}` : ""}
              </span>
              <button
                type="button"
                className="ds-btn ds-btn-secondary ds-btn-sm"
                onClick={() => setPage((value) => value + 1)}
                disabled={productsQuery.isFetching || (pageCount !== null ? page >= pageCount : products.length < PAGE_SIZE)}
              >
                Berikutnya <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </nav>
          </>
        )}
      </main>
    </div>
  );
}
