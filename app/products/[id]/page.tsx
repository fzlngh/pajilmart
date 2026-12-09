"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Heart, Minus, Package, Plus, ShoppingCart, Star } from "lucide-react";
import { apiFetch, apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatDate, formatRupiah } from "@/lib/calculations";
import type { ProductVariantRow } from "@/lib/types";
import { StoreHeader } from "@/components/store/StoreHeader";
import { ErrorBox, Notice, PageHeading, SkeletonRows } from "@/components/store/ui";
import { asArray, asVariantList, errorMessage, isRecord, pickString, toNumber } from "@/components/store/utils";

interface ProductDetail {
  id: number;
  nama: string;
  harga: number;
  stok: number;
  kategori: string | null;
  foto_url: string | null;
  sku: string | null;
  description: string | null;
  created_at: string | null;
  variants: ProductVariantRow[];
}

interface ReviewItem {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string | null;
  author: string;
}

function extractProduct(value: unknown): ProductDetail | null {
  if (!isRecord(value)) return null;
  const base = isRecord(value.product) ? value.product : value;
  if (base.id === undefined || base.id === null) return null;
  return {
    id: toNumber(base.id),
    nama: pickString(base, ["nama", "name"]) || "Produk",
    harga: toNumber(base.harga ?? base.price),
    stok: toNumber(base.stok ?? base.stock),
    kategori: typeof base.kategori === "string" ? base.kategori : null,
    foto_url: typeof base.foto_url === "string" ? base.foto_url : null,
    sku: typeof base.sku === "string" ? base.sku : null,
    description: typeof base.description === "string" ? base.description : null,
    created_at: typeof base.created_at === "string" ? base.created_at : null,
    variants: asVariantList(base.variants ?? value.variants),
  };
}

function extractReviews(value: unknown): ReviewItem[] {
  return asArray<unknown>(value, ["items", "reviews", "data"]).map((entry, index) => {
    const row = isRecord(entry) ? entry : {};
    const author =
      pickString(row, ["customer_name", "display_name", "nama", "name"]) ||
      (isRecord(row.customer) ? pickString(row.customer, ["display_name", "nama"]) : "") ||
      "Pelanggan";
    return {
      id: pickString(row, ["id"]) || `review-${index}`,
      rating: Math.min(5, Math.max(1, toNumber(row.rating) || 5)),
      comment: typeof row.comment === "string" ? row.comment : null,
      created_at: typeof row.created_at === "string" ? row.created_at : null,
      author,
    };
  });
}

function wishlistHas(value: unknown, productId: number): boolean {
  return asArray<unknown>(value, ["items", "products", "data"]).some((entry) => {
    if (!isRecord(entry)) return false;
    if (toNumber(entry.product_id) === productId) return true;
    return isRecord(entry.product) && toNumber(entry.product.id) === productId;
  });
}

export default function ProductDetailPage() {
  const params = useParams<{ id: string }>();
  const productId = params?.id ?? "";
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [quantity, setQuantity] = useState(1);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");

  const productQuery = useQuery({
    queryKey: ["product", productId],
    queryFn: () => apiGet<unknown>(`/api/products/${encodeURIComponent(productId)}`),
    enabled: Boolean(productId),
  });
  const product = extractProduct(productQuery.data);

  const reviewsQuery = useQuery({
    queryKey: ["reviews", productId],
    queryFn: () => apiGet<unknown>(`/api/reviews?product_id=${encodeURIComponent(productId)}`),
    enabled: Boolean(productId),
  });
  const reviews = extractReviews(reviewsQuery.data);

  const wishlistQuery = useQuery({
    queryKey: ["wishlist"],
    queryFn: () => apiGet<unknown>("/api/account/wishlist"),
    enabled: Boolean(user),
  });
  const wished = wishlistHas(wishlistQuery.data, product?.id ?? -1);

  const addMutation = useMutation({
    mutationFn: () =>
      apiPost<unknown>("/api/cart/items", {
        product_id: product?.id,
        quantity,
        variant_id: variantId,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["cart"] });
      setFeedback({ tone: "success", text: "Produk ditambahkan ke keranjang." });
    },
    onError: (error: unknown) => setFeedback({ tone: "error", text: errorMessage(error, "Gagal menambah ke keranjang.") }),
  });

  const wishlistMutation = useMutation({
    mutationFn: () =>
      apiFetch<unknown>("/api/account/wishlist", {
        method: wished ? "DELETE" : "POST",
        body: JSON.stringify({ product_id: product?.id }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["wishlist"] });
      setFeedback({ tone: "success", text: wished ? "Dihapus dari wishlist." : "Disimpan ke wishlist." });
    },
    onError: (error: unknown) => setFeedback({ tone: "error", text: errorMessage(error, "Gagal memperbarui wishlist.") }),
  });

  const reviewMutation = useMutation({
    mutationFn: () =>
      apiPost<unknown>("/api/reviews", {
        product_id: product?.id,
        rating: reviewRating,
        comment: reviewComment.trim(),
      }),
    onSuccess: async () => {
      setReviewComment("");
      setReviewRating(5);
      await queryClient.invalidateQueries({ queryKey: ["reviews", productId] });
      setFeedback({ tone: "success", text: "Terima kasih, ulasan Anda tersimpan." });
    },
    onError: (error: unknown) => setFeedback({ tone: "error", text: errorMessage(error, "Gagal mengirim ulasan.") }),
  });

  if (productQuery.isPending) {
    return (
      <div className="min-h-screen bg-slate-50">
        <StoreHeader />
        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6"><SkeletonRows count={5} /></main>
      </div>
    );
  }

  if (productQuery.isError || !product) {
    return (
      <div className="min-h-screen bg-slate-50">
        <StoreHeader />
        <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
          <ErrorBox
            message={productQuery.isError ? errorMessage(productQuery.error, "Produk tidak dapat dimuat.") : "Produk tidak ditemukan."}
            onRetry={() => void productQuery.refetch()}
          />
          <div className="mt-4 text-center"><Link href="/products" className="ds-btn ds-btn-secondary">Kembali ke katalog</Link></div>
        </main>
      </div>
    );
  }

  const stock = product.stok;
  const outOfStock = stock <= 0;
  const unitPrice = product.harga + (product.variants.find((v) => v.id === variantId)?.price_adjustment ?? 0);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <StoreHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Link href="/products" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali ke produk
        </Link>
        <PageHeading title={product.nama} description={product.kategori ? `Kategori: ${product.kategori}` : "Detail produk"} />

        <div className="ds-grid gap-6 md:ds-grid-2">
          <div className="ds-card">
            <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-slate-100">
              {product.foto_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={product.foto_url} alt={product.nama} className="h-full w-full object-cover" />
              ) : (
                <Package className="h-16 w-16 text-slate-400" aria-hidden="true" />
              )}
            </div>
          </div>

          <div className="ds-card flex flex-col gap-5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="ds-badge ds-badge-blue">{product.kategori || "Produk"}</span>
                <span className={`ds-badge ${outOfStock ? "ds-badge-red" : "ds-badge-green"}`}>
                  {outOfStock ? "Stok habis" : `Tersedia ${stock} unit`}
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900">{formatRupiah(unitPrice)}</p>
              {product.sku ? <p className="ds-muted mt-1">SKU: {product.sku}</p> : null}
            </div>

            {product.description ? <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600">{product.description}</p> : null}

            {product.variants.length > 0 ? (
              <div>
                <p className="ds-label">Pilih varian</p>
                <div className="flex flex-wrap gap-2">
                  {product.variants.filter((variant) => variant.is_active !== false).map((variant) => (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => {
                        setVariantId(variant.id);
                        setQuantity(1);
                      }}
                      className={`rounded-lg border px-3 py-2 text-sm ${
                        variantId === variant.id
                          ? "border-blue-600 bg-blue-50 font-semibold text-blue-700"
                          : "border-slate-200 text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {variant.name}
                      {variant.price_adjustment ? <span className="ml-1 text-xs">({formatRupiah(variant.price_adjustment)})</span> : null}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div>
              <span className="ds-label">Jumlah</span>
              <div className="inline-flex items-center rounded-lg border border-slate-200">
                <button
                  type="button"
                  className="px-3 py-2 text-slate-600 disabled:opacity-40"
                  onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                  disabled={quantity <= 1}
                  aria-label="Kurangi jumlah"
                ><Minus className="h-4 w-4" aria-hidden="true" /></button>
                <span className="w-10 text-center text-sm font-semibold">{quantity}</span>
                <button
                  type="button"
                  className="px-3 py-2 text-slate-600 disabled:opacity-40"
                  onClick={() => setQuantity((value) => Math.min(stock || 1, value + 1))}
                  disabled={outOfStock || quantity >= stock}
                  aria-label="Tambah jumlah"
                ><Plus className="h-4 w-4" aria-hidden="true" /></button>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                className="ds-btn ds-btn-primary flex-1"
                onClick={() => {
                  setFeedback(null);
                  if (!user) {
                    setFeedback({ tone: "error", text: "Silakan masuk untuk menambah ke keranjang." });
                    return;
                  }
                  addMutation.mutate();
                }}
                disabled={outOfStock || addMutation.isPending}
              >
                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                {addMutation.isPending ? "Menambah..." : outOfStock ? "Stok habis" : "Tambah ke keranjang"}
              </button>
              <button
                type="button"
                className="ds-btn ds-btn-secondary"
                onClick={() => {
                  if (!user) {
                    setFeedback({ tone: "error", text: "Silakan masuk untuk menyimpan wishlist." });
                    return;
                  }
                  setFeedback(null);
                  wishlistMutation.mutate();
                }}
                disabled={wishlistMutation.isPending}
                aria-pressed={wished}
              >
                <Heart className={`h-4 w-4 ${wished ? "fill-red-500 text-red-500" : ""}`} aria-hidden="true" />
                {wishlistMutation.isPending ? "Menyimpan..." : wished ? "Tersimpan" : "Wishlist"}
              </button>
            </div>
            {feedback ? <Notice tone={feedback.tone}>{feedback.text}{feedback.tone === "success" ? <Link href="/cart" className="ml-1 underline">Lihat keranjang</Link> : null}</Notice> : null}
          </div>
        </div>

        <section className="mt-10" aria-labelledby="reviews-heading">
          <div className="ds-section">
            <h2 id="reviews-heading" className="ds-title text-xl text-slate-900">Ulasan pelanggan</h2>
            <span className="ds-muted">{reviews.length} ulasan</span>
          </div>
          <div className="ds-grid gap-6 md:ds-grid-2">
            <div className="space-y-3">
              {reviewsQuery.isPending ? (
                <SkeletonRows count={2} />
              ) : reviewsQuery.isError ? (
                <ErrorBox message="Ulasan tidak dapat dimuat." onRetry={() => void reviewsQuery.refetch()} />
              ) : reviews.length === 0 ? (
                <div className="ds-card ds-empty text-sm">Belum ada ulasan untuk produk ini.</div>
              ) : (
                reviews.map((review) => (
                  <article key={review.id} className="ds-card">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-800">{review.author}</span>
                      <span className="flex items-center gap-1 text-xs text-amber-600">
                        <Star className="h-3.5 w-3.5 fill-amber-400" aria-hidden="true" /> {review.rating}/5
                      </span>
                    </div>
                    {review.comment ? <p className="mt-2 text-sm text-slate-600">{review.comment}</p> : null}
                    {review.created_at ? <p className="ds-muted mt-2">{formatDate(review.created_at, false)}</p> : null}
                  </article>
                ))
              )}
            </div>

            <div className="ds-card self-start">
              <h3 className="text-base font-semibold text-slate-900">Tulis ulasan</h3>
              {user ? (
                <form
                  className="mt-4 space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    setFeedback(null);
                    reviewMutation.mutate();
                  }}
                >
                  <label className="block">
                    <span className="ds-label">Rating</span>
                    <select className="ds-select" value={reviewRating} onChange={(event) => setReviewRating(Number(event.target.value))}>
                      {[5, 4, 3, 2, 1].map((rating) => (
                        <option key={rating} value={rating}>{rating} bintang</option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="ds-label">Komentar</span>
                    <textarea
                      className="ds-textarea min-h-24"
                      value={reviewComment}
                      onChange={(event) => setReviewComment(event.target.value)}
                      placeholder="Bagaimana kualitas produk ini?"
                      maxLength={1000}
                    />
                  </label>
                  <button type="submit" className="ds-btn ds-btn-primary" disabled={reviewMutation.isPending}>
                    {reviewMutation.isPending ? "Mengirim..." : "Kirim ulasan"}
                  </button>
                </form>
              ) : (
                <p className="ds-muted mt-3">
                  <Link href="/login" className="font-semibold text-blue-700 underline">Masuk</Link> untuk menulis ulasan.
                </p>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
