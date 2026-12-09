"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Barcode, CheckCircle2, Printer, RefreshCw, Search } from "lucide-react";
import { apiGet, apiPost, newIdempotencyKey } from "@/lib/api";
import { calculateTotals, changeAmount, formatRupiah } from "@/lib/calculations";
import { useAuth } from "@/lib/auth-context";
import { canAccessArea } from "@/lib/permissions";
import type { ProductRow } from "@/lib/types";
import PosShell from "@/components/pos/PosShell";
import ProductTile from "@/components/pos/ProductTile";
import CartPanel from "@/components/pos/CartPanel";
import {
  cartKey,
  normalizeProducts,
  normalizeSession,
  normalizeTransactionResult,
  parseRupiahInput,
  POS_SESSION_KEY,
  POS_TRANSACTIONS_KEY,
  type CartLine,
  type PosPaymentMethod,
} from "@/components/pos/pos-shared";

function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

interface SuccessInfo {
  orderNumber: string;
  total: number;
  paid: number;
  change: number;
  orderId: string;
}

export default function PosTerminalPage() {
  const { user } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const isStaff = Boolean(user && canAccessArea(user.level, "pos"));

  const [search, setSearch] = useState("");
  const [barcode, setBarcode] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>("cash");
  const [paid, setPaid] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<SuccessInfo | null>(null);
  const [idemKey, setIdemKey] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const barcodeRef = useRef<HTMLInputElement>(null);

  const productsQuery = useQuery({
    queryKey: ["pos", "products", debouncedSearch],
    queryFn: () =>
      apiGet<unknown>(
        `/api/products?limit=100&q=${encodeURIComponent(debouncedSearch)}`
      ),
    enabled: isStaff,
  });

  const sessionQuery = useQuery({
    queryKey: POS_SESSION_KEY,
    queryFn: () => apiGet<unknown>("/api/pos/sessions"),
    enabled: isStaff,
    staleTime: 20_000,
    retry: 1,
  });

  const products = useMemo(
    () => normalizeProducts(productsQuery.data),
    [productsQuery.data]
  );
  const session = normalizeSession(sessionQuery.data);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT");
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "F2") {
        event.preventDefault();
        barcodeRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const subtotal = useMemo(
    () => cart.reduce((sum, line) => sum + line.unit_price * line.quantity, 0),
    [cart]
  );
  const totals = useMemo(
    () => calculateTotals({ subtotal, discount: parseRupiahInput(discount) }),
    [subtotal, discount]
  );

  function addProduct(product: ProductRow) {
    if (product.stok <= 0) return;
    const key = cartKey(product.id, null);
    setCart((current) => {
      const existing = current.find(
        (line) => cartKey(line.product_id, line.variant_id) === key
      );
      if (!existing) {
        return [
          ...current,
          {
            product_id: product.id,
            variant_id: null,
            quantity: 1,
            product,
            unit_price: product.harga,
          },
        ];
      }
      return current.map((line) =>
        cartKey(line.product_id, line.variant_id) === key
          ? { ...line, quantity: Math.min(line.quantity + 1, product.stok) }
          : line
      );
    });
    setError("");
  }

  async function handleBarcodeKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const code = barcode.trim();
    if (!code) return;
    setBarcode("");
    const lowered = code.toLowerCase();
    const matches = (product: ProductRow) =>
      (product.sku?.toLowerCase() === lowered) ||
      (product.barcode?.toLowerCase() === lowered);

    const inList = products.find(matches);
    if (inList) {
      addProduct(inList);
      return;
    }

    try {
      const result = await apiGet<unknown>(
        `/api/products?limit=100&q=${encodeURIComponent(code)}`
      );
      const found = normalizeProducts(result);
      const product = found.find(matches) ?? found[0];
      if (product) addProduct(product);
      else setError(`Produk dengan kode "${code}" tidak ditemukan.`);
    } catch {
      setError("Gagal mencari produk berdasarkan barcode. Coba lagi.");
    }
  }

  function changeQuantity(key: string, delta: number) {
    setCart((current) =>
      current
        .map((line) => {
          if (cartKey(line.product_id, line.variant_id) !== key) return line;
          const max = line.product.stok > 0 ? line.product.stok : 99;
          return { ...line, quantity: Math.max(0, Math.min(max, line.quantity + delta)) };
        })
        .filter((line) => line.quantity > 0)
    );
  }

  async function handleSubmit() {
    if (!session || cart.length === 0 || submitting) return;
    const paidAmount = paymentMethod === "cash" ? parseRupiahInput(paid) : 0;
    if (paymentMethod === "cash" && paidAmount < totals.grandTotal) return;

    const key = idemKey || newIdempotencyKey("pos");
    setIdemKey(key);
    setSubmitting(true);
    setError("");

    try {
      const result = await apiPost<unknown>(
        "/api/pos/transactions",
        {
          items: cart.map(({ product_id, variant_id, quantity }) => ({
            product_id,
            variant_id: variant_id ?? null,
            quantity,
          })),
          payment_method: paymentMethod,
          paid_amount: paidAmount,
          session_id: session.id,
          customer_id: null,
          idempotency_key: key,
          discount: parseRupiahInput(discount),
        },
        key
      );

      const { invoiceUrl, orderId, orderNumber } = normalizeTransactionResult(result);
      const receiptTarget = orderId || orderNumber;

      if (invoiceUrl) {
        window.location.assign(invoiceUrl);
        return;
      }

      setSuccess({
        orderNumber: orderNumber || orderId || "Transaksi",
        orderId: receiptTarget,
        total: totals.grandTotal,
        paid: paidAmount,
        change: changeAmount(paidAmount, totals.grandTotal),
      });
      setCart([]);
      setDiscount("");
      setPaid("");
      setIdemKey("");
      setSubmitting(false);
      void queryClient.invalidateQueries({ queryKey: POS_SESSION_KEY });
      void queryClient.invalidateQueries({ queryKey: POS_TRANSACTIONS_KEY });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Transaksi gagal. Silakan coba lagi."
      );
      setSubmitting(false);
    }
  }

  function finishPayment(receiptTarget: string) {
    setCart([]);
    setDiscount("");
    setPaid("");
    setIdemKey("");
    setSubmitting(false);
    void queryClient.invalidateQueries({ queryKey: POS_SESSION_KEY });
    void queryClient.invalidateQueries({ queryKey: POS_TRANSACTIONS_KEY });
    router.replace(
      `/pos/receipts${receiptTarget ? `?order_id=${encodeURIComponent(receiptTarget)}` : ""}`
    );
  }

  return (
    <PosShell
      title="Terminal Kasir"
      description="Pilih produk, pindai barcode, lalu terima pembayaran."
    >
      {!sessionQuery.isLoading && !session && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Belum ada sesi kasir aktif. Buka sesi sebelum melakukan transaksi.</span>
          <Link href="/pos/session" className="font-bold underline">
            Buka sesi sekarang
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="grid gap-3 border-b border-slate-100 p-4 md:grid-cols-2">
            <div>
              <label className="ds-label" htmlFor="pos-search">
                Cari produk
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="pos-search"
                  ref={searchRef}
                  className="ds-input pl-9"
                  placeholder="Nama produk atau SKU (tekan /)"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  autoComplete="off"
                />
              </div>
            </div>
            <div>
              <label className="ds-label" htmlFor="pos-barcode">
                Barcode / SKU
              </label>
              <div className="relative">
                <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="pos-barcode"
                  ref={barcodeRef}
                  className="ds-input pl-9"
                  placeholder="Pindai atau ketik kode, lalu Enter (F2)"
                  value={barcode}
                  onChange={(event) => setBarcode(event.target.value)}
                  onKeyDown={handleBarcodeKeyDown}
                  autoComplete="off"
                />
              </div>
            </div>
          </div>

          <div className="p-4">
            <div className="ds-section">
              <h2 className="text-base font-bold text-slate-800">
                Produk{" "}
                <span className="ds-muted font-normal">({products.length})</span>
              </h2>
              <span className="ds-muted">Klik kartu produk untuk menambah</span>
            </div>

            {productsQuery.isLoading ? (
              <div className="ds-grid ds-grid-3 lg:ds-grid-4">
                {Array.from({ length: 8 }).map((_, index) => (
                  <div key={index} className="ds-skeleton h-[150px] w-full rounded-2xl" />
                ))}
              </div>
            ) : productsQuery.isError ? (
              <div className="ds-empty">
                <AlertTriangle className="mx-auto h-8 w-8 text-red-400" />
                <p className="mt-3 font-semibold">Gagal memuat produk</p>
                <p className="ds-muted mt-1">
                  {productsQuery.error instanceof Error ? productsQuery.error.message : ""}
                </p>
                <button
                  type="button"
                  className="ds-btn ds-btn-secondary ds-btn-sm mt-3"
                  onClick={() => void productsQuery.refetch()}
                >
                  <RefreshCw className="h-4 w-4" /> Coba lagi
                </button>
              </div>
            ) : products.length === 0 ? (
              <div className="ds-empty">
                <Search className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-3 font-semibold">Produk tidak ditemukan</p>
                <p className="ds-muted mt-1">Coba kata kunci lain atau kosongkan pencarian.</p>
              </div>
            ) : (
              <div className="ds-grid ds-grid-2 md:ds-grid-3 xl:ds-grid-4">
                {products.map((product) => (
                  <ProductTile key={product.id} product={product} onAdd={addProduct} />
                ))}
              </div>
            )}
          </div>
        </section>

        <div className="xl:sticky xl:top-[84px] xl:self-start">
          <CartPanel
            cart={cart}
            onChangeQuantity={changeQuantity}
            onRemove={(key) =>
              setCart((current) =>
                current.filter(
                  (line) => cartKey(line.product_id, line.variant_id) !== key
                )
              )
            }
            onClear={() => setCart([])}
            discount={discount}
            onDiscountChange={(value) => {
              setDiscount(value);
              setError("");
            }}
            paymentMethod={paymentMethod}
            onPaymentMethodChange={(method) => {
              setPaymentMethod(method);
              setError("");
            }}
            paid={paid}
            onPaidChange={(value) => {
              setPaid(value);
              setError("");
            }}
            onSubmit={() => void handleSubmit()}
            submitting={submitting}
            error={error}
            totals={totals}
            sessionOpen={session?.status === "OPEN"}
            sessionLoading={sessionQuery.isLoading}
          />
        </div>
      </div>

      {success && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="text-center">
              <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
              <h2 className="ds-title mt-3 text-xl">Transaksi berhasil</h2>
              <p className="ds-muted mt-1">{success.orderNumber}</p>
            </div>
            <dl className="mt-5 space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Total</dt>
                <dd className="font-bold">{formatRupiah(success.total)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Dibayar</dt>
                <dd>{formatRupiah(success.paid)}</dd>
              </div>
              <div className="flex justify-between text-emerald-700">
                <dt className="font-semibold">Kembalian</dt>
                <dd className="font-bold">{formatRupiah(success.change)}</dd>
              </div>
            </dl>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="ds-btn ds-btn-secondary"
                onClick={() => setSuccess(null)}
              >
                Transaksi Baru
              </button>
              <Link
                href={`/pos/receipts?order_id=${encodeURIComponent(success.orderId)}`}
                className="ds-btn ds-btn-primary"
              >
                <Printer className="h-4 w-4" /> Cetak Struk
              </Link>
            </div>
          </div>
        </div>
      )}
    </PosShell>
  );
}
