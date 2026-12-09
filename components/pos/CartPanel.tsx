"use client";

import { Minus, Plus, Trash2, Wallet, CreditCard, ShoppingBasket } from "lucide-react";
import type { TotalsOutput } from "@/lib/calculations";
import { changeAmount, formatRupiah } from "@/lib/calculations";
import {
  cartKey,
  parseRupiahInput,
  type CartLine,
  type PosPaymentMethod,
} from "@/components/pos/pos-shared";

interface CartPanelProps {
  cart: CartLine[];
  onChangeQuantity: (key: string, delta: number) => void;
  onRemove: (key: string) => void;
  onClear: () => void;
  discount: string;
  onDiscountChange: (value: string) => void;
  paymentMethod: PosPaymentMethod;
  onPaymentMethodChange: (method: PosPaymentMethod) => void;
  paid: string;
  onPaidChange: (value: string) => void;
  onSubmit: () => void;
  submitting: boolean;
  error: string;
  totals: TotalsOutput;
  sessionOpen: boolean;
  sessionLoading: boolean;
}

export default function CartPanel({
  cart,
  onChangeQuantity,
  onRemove,
  onClear,
  discount,
  onDiscountChange,
  paymentMethod,
  onPaymentMethodChange,
  paid,
  onPaidChange,
  onSubmit,
  submitting,
  error,
  totals,
  sessionOpen,
  sessionLoading,
}: CartPanelProps) {
  const paidValue = parseRupiahInput(paid);
  const discountValue = parseRupiahInput(discount);
  const shortfall = Math.max(0, totals.grandTotal - paidValue);
  const change = changeAmount(paidValue, totals.grandTotal);
  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const empty = cart.length === 0;
  const disabled =
    submitting ||
    empty ||
    !sessionOpen ||
    sessionLoading ||
    (paymentMethod === "cash" && shortfall > 0);

  function quickPaid(amount: number) {
    onPaidChange(String(amount));
  }

  return (
    <aside className="flex h-full min-h-[520px] flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <ShoppingBasket className="h-5 w-5 text-emerald-600" />
          <h2 className="text-base font-bold text-slate-800">Keranjang</h2>
          <span className="ds-badge ds-badge-blue">{itemCount} item</span>
        </div>
        {!empty && (
          <button
            type="button"
            onClick={onClear}
            className="ds-btn ds-btn-secondary ds-btn-sm"
            disabled={submitting}
          >
            Kosongkan
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {empty ? (
          <div className="ds-empty">
            <ShoppingBasket className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 font-semibold text-slate-700">Keranjang masih kosong</p>
            <p className="ds-muted mt-1">Klik produk atau pindai barcode untuk menambah item.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {cart.map((line) => {
              const key = cartKey(line.product_id, line.variant_id);
              return (
                <li key={key} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-800">
                      {line.product.nama}
                    </p>
                    <p className="ds-muted text-xs">
                      {formatRupiah(line.unit_price)} / satuan
                    </p>
                    <p className="mt-1 text-sm font-bold text-emerald-700">
                      {formatRupiah(line.unit_price * line.quantity)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onChangeQuantity(key, -1)}
                      aria-label={`Kurangi ${line.product.nama}`}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      disabled={submitting}
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-9 text-center text-sm font-bold tabular-nums">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeQuantity(key, 1)}
                      aria-label={`Tambah ${line.product.nama}`}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      disabled={submitting}
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(key)}
                      aria-label={`Hapus ${line.product.nama}`}
                      className="ml-1 flex h-9 w-9 items-center justify-center rounded-lg border border-red-100 bg-red-50 text-red-600 hover:bg-red-100"
                      disabled={submitting}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-slate-100 px-4 py-3">
        <label className="ds-label" htmlFor="pos-discount">
          Diskon (rupiah)
        </label>
        <input
          id="pos-discount"
          className="ds-input"
          inputMode="numeric"
          placeholder="0"
          value={discount}
          onChange={(event) => onDiscountChange(event.target.value.replace(/[^\d]/g, ""))}
          disabled={submitting}
        />
        <p className="ds-muted mt-1">Diskon: {formatRupiah(discountValue)}</p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onPaymentMethodChange("cash")}
            className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition ${
              paymentMethod === "cash"
                ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
            disabled={submitting}
          >
            <Wallet className="h-5 w-5" /> Tunai
          </button>
          <button
            type="button"
            onClick={() => onPaymentMethodChange("xendit")}
            className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition ${
              paymentMethod === "xendit"
                ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
            disabled={submitting}
          >
            <CreditCard className="h-5 w-5" /> Digital Xendit
          </button>
        </div>

        {paymentMethod === "cash" && (
          <div className="mt-3">
            <label className="ds-label" htmlFor="pos-paid">
              Uang diterima
            </label>
            <input
              id="pos-paid"
              className="ds-input text-base font-semibold"
              inputMode="numeric"
              placeholder="0"
              value={paid}
              onChange={(event) => onPaidChange(event.target.value.replace(/[^\d]/g, ""))}
              disabled={submitting}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => quickPaid(totals.grandTotal)} disabled={submitting}>
                Uang pas
              </button>
              {[50_000, 100_000].map((amount) => (
                <button
                  key={amount}
                  type="button"
                  className="ds-btn ds-btn-secondary ds-btn-sm"
                  onClick={() => quickPaid(Math.max(totals.grandTotal, amount))}
                  disabled={submitting}
                >
                  {formatRupiah(amount)}
                </button>
              ))}
            </div>
            <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
              {shortfall > 0 ? (
                <span className="font-semibold text-red-600">
                  Kurang {formatRupiah(shortfall)}
                </span>
              ) : (
                <span className="flex justify-between font-semibold text-emerald-700">
                  <span>Kembalian</span>
                  <span>{formatRupiah(change)}</span>
                </span>
              )}
            </div>
          </div>
        )}

        <dl className="mt-4 space-y-1.5 border-t border-dashed border-slate-200 pt-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-500">Subtotal</dt>
            <dd className="tabular-nums">{formatRupiah(totals.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Diskon</dt>
            <dd className="tabular-nums">-{formatRupiah(totals.discountTotal)}</dd>
          </div>
          <div className="flex justify-between text-lg font-bold text-slate-900">
            <dt>Total</dt>
            <dd className="tabular-nums text-emerald-700">{formatRupiah(totals.grandTotal)}</dd>
          </div>
        </dl>

        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={onSubmit}
          disabled={disabled}
          className="ds-btn ds-btn-primary mt-4 min-h-[56px] w-full text-base font-bold"
        >
          {submitting
            ? "Memproses transaksi..."
            : sessionLoading
              ? "Memuat sesi..."
              : !sessionOpen
                ? "Buka sesi terlebih dahulu"
                : empty
                  ? "Keranjang kosong"
                  : `Bayar ${formatRupiah(totals.grandTotal)}`}
        </button>
        {paymentMethod === "xendit" && (
          <p className="ds-muted mt-2 text-center">
            Pembayaran akan dilanjutkan ke halaman invoice Xendit.
          </p>
        )}
      </div>
    </aside>
  );
}
