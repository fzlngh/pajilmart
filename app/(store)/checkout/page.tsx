"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CreditCard, MapPin, PackageCheck, ShieldCheck, Store } from "lucide-react";
import { apiGet, apiPost, newIdempotencyKey } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatRupiah } from "@/lib/calculations";
import type { AddressRow, CartItemInput, CheckoutPreview, FulfillmentType, StoreSettings } from "@/lib/types";
import { StoreHeader } from "@/components/store/StoreHeader";
import { AddressSearchInput, type AddressSearchSelection } from "@/components/store/AddressSearchInput";
import { ErrorBox, Notice, PageHeading, SkeletonRows } from "@/components/store/ui";
import { payOrder } from "@/components/store/payment";
import { asAddressList, asArray, errorMessage, isRecord, pickId, pickString, toNumber } from "@/components/store/utils";

interface AddressForm {
  label: string;
  recipient_name: string;
  phone: string;
  address_line: string;
  city: string;
  postal_code: string;
  location_place_id: string | null;
  latitude: number | null;
  longitude: number | null;
  is_default: boolean;
}

const EMPTY_ADDRESS: AddressForm = {
  label: "",
  recipient_name: "",
  phone: "",
  address_line: "",
  city: "",
  postal_code: "",
  location_place_id: null,
  latitude: null,
  longitude: null,
  is_default: false,
};

interface DeliveryQuote {
  distance_km: number;
  shipping_cost: number;
  duration: string | null;
}

function toDeliveryQuote(value: unknown): DeliveryQuote | null {
  if (!isRecord(value)) return null;
  const raw = isRecord(value.quote) ? value.quote : value;
  const distance = toNumber(raw.distance_km);
  if (distance <= 0) return null;
  return {
    distance_km: distance,
    shipping_cost: toNumber(raw.shipping_cost),
    duration: typeof raw.duration === "string" ? raw.duration : null,
  };
}

function toPreview(value: unknown): CheckoutPreview | null {
  if (!isRecord(value)) return null;
  const raw = isRecord(value.preview) ? value.preview : value;
  const subtotal = toNumber(raw.subtotal);
  return {
    subtotal,
    discount_total: toNumber(raw.discount_total ?? raw.discount),
    tax_total: toNumber(raw.tax_total),
    shipping_cost: toNumber(raw.shipping_cost ?? raw.shipping),
    service_fee: toNumber(raw.service_fee),
    grand_total: toNumber(raw.grand_total ?? raw.total ?? subtotal),
    items: Array.isArray(raw.items)
      ? raw.items.map((entry, index) => {
          const item = isRecord(entry) ? entry : {};
          return {
            product_id: toNumber(item.product_id),
            product_name: pickString(item, ["product_name", "nama"]) || "Produk",
            sku: typeof item.sku === "string" ? item.sku : null,
            variant_id: typeof item.variant_id === "string" ? item.variant_id : null,
            variant_name: typeof item.variant_name === "string" ? item.variant_name : null,
            quantity: toNumber(item.quantity),
            unit_price: toNumber(item.unit_price),
            line_total: toNumber(item.line_total),
          };
        })
      : [],
  };
}

function resolveOrderId(value: unknown): string {
  const direct = pickId(value, ["order_id", "id", "orderId"]);
  if (direct) return direct;
  if (isRecord(value)) {
    const order = pickId(value.order, ["order_id", "id"]);
    if (order) return order;
  }
  return "";
}

function extractCartItems(value: unknown): CartItemInput[] {
  return asArray<unknown>(value, ["items", "cart_items", "data"])
    .map((entry) => {
      const item = isRecord(entry) ? entry : {};
      return {
        product_id: toNumber(item.product_id),
        variant_id: typeof item.variant_id === "string" ? item.variant_id : null,
        quantity: toNumber(item.quantity),
      };
    })
    .filter((item) => item.product_id > 0 && item.quantity > 0);
}

export default function CheckoutPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, loading } = useAuth();

  const [fulfillment, setFulfillment] = useState<FulfillmentType>("pickup");
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [addressForm, setAddressForm] = useState<AddressForm>(EMPTY_ADDRESS);
  const [coupon, setCoupon] = useState("");
  const [notes, setNotes] = useState("");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const idempotencyKey = useRef<string | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace("/login?next=/checkout");
  }, [loading, user, router]);

  const settingsQuery = useQuery({
    queryKey: ["admin", "settings"],
    queryFn: () => apiGet<StoreSettings>("/api/admin/settings"),
    retry: false,
  });
  const settings = isRecord(settingsQuery.data) ? settingsQuery.data : null;
  const pickupEnabled = typeof settings?.pickup_enabled === "boolean" ? settings.pickup_enabled : true;
  const deliveryEnabled = typeof settings?.delivery_enabled === "boolean" ? settings.delivery_enabled : true;

  const addressesQuery = useQuery({
    queryKey: ["addresses"],
    queryFn: () => apiGet<unknown>("/api/account/addresses"),
    enabled: Boolean(user) && fulfillment === "delivery",
  });
  const addresses = asAddressList(addressesQuery.data);

  const cartQuery = useQuery({
    queryKey: ["cart"],
    queryFn: () => apiGet<unknown>("/api/cart"),
    enabled: Boolean(user),
  });
  const cartItems = useMemo(() => extractCartItems(cartQuery.data), [cartQuery.data]);

  useEffect(() => {
    if (addresses.length === 0) {
      setSelectedAddressId("");
      return;
    }
    setSelectedAddressId((current) =>
      addresses.some((address) => address.id === current)
        ? current
        : (addresses.find((address) => address.is_default)?.id ?? addresses[0].id)
    );
  }, [addresses]);

  const previewPayload = useMemo(
    () => ({
      items: cartItems,
      fulfillment_type: fulfillment,
      address_id: fulfillment === "delivery" ? selectedAddressId || null : null,
      coupon_code: coupon.trim() || null,
    }),
    [cartItems, fulfillment, selectedAddressId, coupon]
  );
  const payload = useMemo(
    () => ({ ...previewPayload, notes: notes.trim() || null }),
    [previewPayload, notes]
  );

  useEffect(() => {
    idempotencyKey.current = null;
  }, [payload]);

  function clearPayError() {
    setPayError(null);
  }

  const previewQuery = useQuery({
    queryKey: ["checkout-preview", previewPayload],
    queryFn: () =>
      apiPost<unknown>("/api/checkout/preview", previewPayload).then((response) => {
        const parsed = toPreview(response);
        if (!parsed) throw new Error("Ringkasan pembayaran tidak valid.");
        return parsed;
      }),
    enabled:
      Boolean(user) &&
      cartQuery.isSuccess &&
      cartItems.length > 0 &&
      (fulfillment !== "delivery" || Boolean(selectedAddressId)),
  });
  const preview = previewQuery.data;

  const addressMutation = useMutation({
    mutationFn: (form: AddressForm) => apiPost<unknown>("/api/account/addresses", form),
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: ["addresses"] });
      const createdId = pickId(response, ["id"]);
      if (createdId) setSelectedAddressId(createdId);
      setAddressForm(EMPTY_ADDRESS);
      setShowAddressForm(false);
    },
  });

  const shippingQuoteQuery = useQuery({
    queryKey: ["checkout-shipping-quote", selectedAddressId, cartItems, coupon.trim()],
    queryFn: () =>
      apiPost<unknown>("/api/checkout/shipping-quote", {
        address_id: selectedAddressId,
        items: cartItems,
        coupon_code: coupon.trim() || null,
      }).then((response) => {
        const quote = toDeliveryQuote(response);
        if (!quote) throw new Error("Respons ongkir tidak valid.");
        return quote;
      }),
    enabled:
      Boolean(user) &&
      fulfillment === "delivery" &&
      Boolean(selectedAddressId) &&
      cartItems.length > 0 &&
      cartQuery.isSuccess,
    staleTime: 30_000,
  });
  const deliveryQuote = shippingQuoteQuery.data;
  const finalPreview =
    fulfillment === "delivery"
      ? preview && deliveryQuote
        ? {
          ...preview,
          shipping_cost: deliveryQuote.shipping_cost,
          grand_total: preview.grand_total - preview.shipping_cost + deliveryQuote.shipping_cost,
        }
        : null
      : preview;

  const checkoutMutation = useMutation({
    mutationFn: () => {
      if (!idempotencyKey.current) idempotencyKey.current = newIdempotencyKey("checkout");
      return apiPost<unknown>(
        "/api/checkout",
        { ...payload, idempotency_key: idempotencyKey.current },
        idempotencyKey.current
      ).then((response) => {
        const id = resolveOrderId(response);
        if (!id) throw new Error("Pesanan berhasil dibuat tetapi nomor pesanan tidak tersedia. Cek halaman pesanan.");
        return id;
      });
    },
    onSuccess: (id) => {
      setOrderId(id);
      setPayError(null);
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      if (fulfillment === "delivery") {
        router.push(`/orders/${encodeURIComponent(id)}`);
        return;
      }
      void handlePay(id);
    },
  });

  async function handlePay(id: string) {
    setPaying(true);
    setPayError(null);
    try {
      await payOrder(id);
    } catch (error) {
      setPayError(errorMessage(error, "Pembayaran gagal. Silakan coba lagi."));
    } finally {
      setPaying(false);
    }
  }

  function applyAddressPlace(place: AddressSearchSelection) {
    setAddressForm((current) => ({
      ...current,
      address_line: place.address,
      city: place.city || current.city,
      postal_code: place.postal_code || current.postal_code,
      location_place_id: place.place_id,
      latitude: place.latitude,
      longitude: place.longitude,
    }));
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <StoreHeader />
        <main className="mx-auto max-w-5xl px-4 py-8"><SkeletonRows count={5} /></main>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50">
        <StoreHeader />
        <main className="mx-auto max-w-2xl px-4 py-12">
          <div className="ds-card ds-empty">
            <h1 className="text-lg font-semibold text-slate-800">Masuk untuk melanjutkan checkout</h1>
            <p className="mt-2 text-sm">Anda perlu masuk sebagai pelanggan untuk membuat pesanan.</p>
            <Link href="/login?next=/checkout" className="ds-btn ds-btn-primary mt-5">Masuk</Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <StoreHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Link href="/cart" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali ke keranjang
        </Link>
        <PageHeading title="Checkout" description="Lengkapi pengiriman, periksa total, lalu bayar." />

        <div className="ds-grid gap-6 lg:ds-grid-2">
          <div className="space-y-5">
            {cartQuery.isError ? (
              <ErrorBox message="Keranjang tidak dapat dimuat untuk checkout." onRetry={() => void cartQuery.refetch()} />
            ) : cartQuery.isSuccess && cartItems.length === 0 ? (
              <div className="ds-card">
                <Notice tone="error">Keranjang kosong. Tambahkan produk sebelum checkout.</Notice>
                <Link href="/products" className="ds-btn ds-btn-secondary mt-3">Lihat produk</Link>
              </div>
            ) : null}
            <section className="ds-card">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-xs text-white">1</span>
                Metode pemenuhan
              </h2>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setFulfillment("pickup"); clearPayError(); }}
                  disabled={!pickupEnabled}
                  className={`rounded-xl border p-3 text-left text-sm disabled:opacity-50 ${fulfillment === "pickup" ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-700"}`}
                >
                  <Store className="mb-1 h-5 w-5" aria-hidden="true" />
                  <span className="block font-semibold">Ambil di toko</span>
                  <span className="ds-muted">Tanpa biaya kirim</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setFulfillment("delivery"); clearPayError(); }}
                  disabled={!deliveryEnabled}
                  className={`rounded-xl border p-3 text-left text-sm disabled:opacity-50 ${fulfillment === "delivery" ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-700"}`}
                >
                  <MapPin className="mb-1 h-5 w-5" aria-hidden="true" />
                  <span className="block font-semibold">Dikirim</span>
                  <span className="ds-muted">Ke alamat pilihan</span>
                </button>
              </div>

              {fulfillment === "delivery" ? (
                <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                  {addressesQuery.isPending ? (
                    <SkeletonRows count={2} />
                  ) : addressesQuery.isError ? (
                    <ErrorBox message="Alamat tidak dapat dimuat." onRetry={() => void addressesQuery.refetch()} />
                  ) : addresses.length === 0 ? (
                    <p className="ds-muted">Belum ada alamat. Tambahkan alamat pengiriman terlebih dahulu.</p>
                  ) : (
                    <div className="space-y-2">
                      {addresses.map((address) => (
                        <label
                          key={address.id}
                          className={`block cursor-pointer rounded-xl border p-3 text-sm ${selectedAddressId === address.id ? "border-blue-600 bg-blue-50" : "border-slate-200"}`}
                        >
                          <input
                            type="radio"
                            name="address"
                            className="mr-2"
                            checked={selectedAddressId === address.id}
                            onChange={() => { setSelectedAddressId(address.id); clearPayError(); }}
                          />
                          <span className="font-semibold text-slate-800">{address.label}</span>
                          {address.is_default ? <span className="ds-badge ds-badge-blue ml-2">Utama</span> : null}
                          <p className="ds-muted mt-1 pl-6">{address.recipient_name} · {address.phone}</p>
                          <p className="ds-muted pl-6">{address.address_line}, {address.city} {address.postal_code}</p>
                        </label>
                      ))}
                    </div>
                  )}
                  <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => setShowAddressForm((open) => !open)}>
                    {showAddressForm ? "Tutup formulir" : "+ Tambah alamat baru"}
                  </button>
                  <Link href="/account/addresses" className="ml-3 text-sm font-medium text-blue-700 hover:underline">
                    Kelola alamat tersimpan
                  </Link>
                  {shippingQuoteQuery.isError ? (
                    <div className="mt-3">
                      <Notice tone="error">
                        {errorMessage(shippingQuoteQuery.error, "Ongkir tidak dapat dihitung. Periksa alamat dan pengaturan lokasi toko.")}
                      </Notice>
                    </div>
                  ) : null}
                  {formError ? <Notice tone="error">{formError}</Notice> : null}
                  {addressMutation.isError ? <Notice tone="error">{errorMessage(addressMutation.error, "Gagal menyimpan alamat.")}</Notice> : null}

                  {showAddressForm ? (
                    <form
                      className="space-y-3 rounded-xl bg-slate-50 p-3"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!addressForm.label.trim() || !addressForm.recipient_name.trim() || !addressForm.address_line.trim() || !addressForm.city.trim() || !addressForm.location_place_id || addressForm.latitude === null || addressForm.longitude === null) {
                          setFormError("Lengkapi data penerima dan pilih hasil pencarian OpenStreetMap.");
                          return;
                        }
                        setFormError(null);
                        addressMutation.mutate(addressForm);
                      }}
                    >
                      <div className="grid gap-3 sm:ds-grid-2">
                        <label><span className="ds-label">Label alamat</span><input className="ds-input" value={addressForm.label} onChange={(e) => setAddressForm({ ...addressForm, label: e.target.value })} placeholder="Rumah" /></label>
                        <label><span className="ds-label">Nama penerima</span><input className="ds-input" value={addressForm.recipient_name} onChange={(e) => setAddressForm({ ...addressForm, recipient_name: e.target.value })} /></label>
                        <label><span className="ds-label">Telepon</span><input className="ds-input" value={addressForm.phone} onChange={(e) => setAddressForm({ ...addressForm, phone: e.target.value })} inputMode="tel" /></label>
                        <label><span className="ds-label">Kota</span><input className="ds-input" value={addressForm.city} onChange={(e) => setAddressForm({ ...addressForm, city: e.target.value })} /></label>
                        <label><span className="ds-label">Kode pos</span><input className="ds-input" value={addressForm.postal_code} onChange={(e) => setAddressForm({ ...addressForm, postal_code: e.target.value })} /></label>
                      </div>
                      <AddressSearchInput
                        id="checkout-address"
                        label="Cari alamat"
                        value={addressForm.address_line}
                        onChange={(address) =>
                          setAddressForm((current) => ({
                            ...current,
                            address_line: address,
                            location_place_id: null,
                            latitude: null,
                            longitude: null,
                          }))
                        }
                        onSelect={applyAddressPlace}
                        required
                      />
                      <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input type="checkbox" checked={addressForm.is_default} onChange={(e) => setAddressForm({ ...addressForm, is_default: e.target.checked })} />
                        Jadikan alamat utama
                      </label>
                      <button type="submit" className="ds-btn ds-btn-primary ds-btn-sm" disabled={addressMutation.isPending}>
                        {addressMutation.isPending ? "Menyimpan..." : "Simpan alamat"}
                      </button>
                    </form>
                  ) : null}
                </div>
              ) : (
                <p className="ds-muted mt-4 flex items-center gap-2"><PackageCheck className="h-4 w-4" aria-hidden="true" /> Ambil pesanan di toko setelah pembayaran dikonfirmasi. Kode ambil akan muncul di halaman pesanan.</p>
              )}
            </section>

            <section className="ds-card">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-xs text-white">2</span>
                Kupon & catatan
              </h2>
              <div className="mt-4 space-y-3">
                <label className="block">
                  <span className="ds-label">Kode kupon (opsional)</span>
                  <input
                    className="ds-input uppercase"
                    value={coupon}
                    onChange={(event) => { setCoupon(event.target.value); clearPayError(); }}
                    placeholder="Masukkan kode kupon"
                  />
                </label>
                <label className="block">
                  <span className="ds-label">Catatan pesanan (opsional)</span>
                  <textarea
                    className="ds-textarea min-h-20"
                    value={notes}
                    onChange={(event) => { setNotes(event.target.value); clearPayError(); }}
                    placeholder="Contoh: tolong bungkus terpisah"
                    maxLength={500}
                  />
                </label>
              </div>
            </section>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <section className="ds-card">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-xs text-white">3</span>
                Ringkasan pembayaran
              </h2>


              {previewQuery.isError ? <div className="mt-3"><Notice tone="error">{errorMessage(previewQuery.error, "Gagal menghitung total.")}</Notice></div> : null}
              {fulfillment === "delivery" && shippingQuoteQuery.isError ? (
                <div className="mt-3">
                  <Notice tone="error">{errorMessage(shippingQuoteQuery.error, "Gagal menghitung jarak dan ongkir OpenStreetMap.")}</Notice>
                </div>
              ) : null}
              {checkoutMutation.isError ? <div className="mt-3"><Notice tone="error">{errorMessage(checkoutMutation.error, "Gagal membuat pesanan.")}</Notice></div> : null}
              {previewQuery.isFetching || (fulfillment === "delivery" && shippingQuoteQuery.isFetching) ? (
                <p className="ds-muted mt-4">Menghitung total dan jarak rute berkendara...</p>
              ) : null}
              {finalPreview ? (
                <div className="mt-4 space-y-2 text-sm">
                  {finalPreview.items.map((item, index) => (
                    <div key={`${item.product_id}-${item.variant_id ?? "base"}-${index}`} className="flex justify-between gap-3 text-slate-600">
                      <span className="truncate">{item.product_name} × {item.quantity}</span>
                      <span className="shrink-0">{formatRupiah(item.line_total)}</span>
                    </div>
                  ))}
                  <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                    <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{formatRupiah(finalPreview.subtotal)}</span></div>
                    {finalPreview.discount_total > 0 ? <div className="flex justify-between text-green-700"><span>Diskon</span><span>-{formatRupiah(finalPreview.discount_total)}</span></div> : null}
                    <div className="flex justify-between text-slate-600"><span>Pajak</span><span>{formatRupiah(finalPreview.tax_total)}</span></div>
                    <div className="flex justify-between text-slate-600">
                      <span>Ongkir</span>
                      <span>
                        {formatRupiah(finalPreview.shipping_cost)}
                      </span>
                    </div>
                    {deliveryQuote ? (
                      <div className="flex justify-between text-slate-500">
                        <span>Jarak jalan OpenStreetMap</span>
                        <span>{deliveryQuote.distance_km.toFixed(2)} km{deliveryQuote.duration ? ` · ${deliveryQuote.duration.replace("s", " detik")}` : ""}</span>
                      </div>
                    ) : null}
                    <div className="flex justify-between text-slate-600"><span>Biaya layanan</span><span>{formatRupiah(finalPreview.service_fee)}</span></div>
                    <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
                      <span>Total</span>
                      <span>{formatRupiah(finalPreview.grand_total)}</span>
                    </div>
                    {fulfillment === "delivery" ? (
                      <p className="ds-muted text-xs">
                        Ongkir menggunakan jarak rute berkendara dari alamat toko ke alamat pilihan. Admin akan memperbarui status saat paket dikirim.
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : !previewQuery.isError && !previewQuery.isFetching ? (
                <p className="ds-muted mt-4">
                  {fulfillment === "delivery" && !selectedAddressId
                    ? "Pilih alamat pengiriman untuk menghitung total."
                    : fulfillment === "delivery" && !deliveryQuote
                      ? "Ongkir belum dapat dihitung. Pastikan alamat dipilih dari OpenStreetMap dan lokasi toko sudah diatur."
                    : "Total akan dihitung otomatis oleh server."}
                </p>
              ) : null}

              {payError ? <div className="mt-3"><Notice tone="error">{payError}</Notice></div> : null}

              <div className="mt-5 space-y-2">
                {finalPreview && !orderId ? (
                  <button
                    type="button"
                    className="ds-btn ds-btn-primary w-full"
                    onClick={() => {
                      setPayError(null);
                      checkoutMutation.mutate();
                    }}
                    disabled={
                      previewQuery.isFetching ||
                      shippingQuoteQuery.isFetching ||
                      (fulfillment === "delivery" && (!deliveryQuote || shippingQuoteQuery.isError)) ||
                      checkoutMutation.isPending
                    }
                  >
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                    {checkoutMutation.isPending
                      ? "Membuat pesanan..."
                      : fulfillment === "delivery"
                        ? "Buat pesanan"
                        : "Lanjut Bayar"}
                  </button>
                ) : orderId ? (
                  <button type="button" className="ds-btn ds-btn-primary w-full" onClick={() => void handlePay(orderId)} disabled={paying}>
                    {paying ? "Membuka pembayaran..." : "Bayar lagi dengan Xendit"}
                  </button>
                ) : null}
                {fulfillment === "delivery" && !selectedAddressId ? <p className="ds-muted">Pilih atau tambahkan alamat terlebih dahulu.</p> : null}
                {orderId ? (
                  <Link href={`/orders/${encodeURIComponent(orderId)}`} className="ds-btn ds-btn-secondary w-full">Lihat pesanan saya</Link>
                ) : null}
              </div>
              <p className="ds-muted mt-4 flex items-center gap-1.5"><ShieldCheck className="h-4 w-4" aria-hidden="true" /> Pembayaran diproses melalui Xendit Invoice.</p>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
