"use client";

import Link from "next/link";
import { formatRupiah } from "@/lib/calculations";
import { paymentMethodLabel, paymentStatusLabel } from "@/components/pos/pos-shared";

export interface ReceiptPaperItem {
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

interface ReceiptPaperProps {
  storeName: string;
  address?: string;
  phone?: string;
  receiptNumber?: string | null;
  orderNumber: string;
  date: string;
  cashierName?: string | null;
  items: ReceiptPaperItem[];
  subtotal: number;
  discount?: number;
  tax?: number;
  total: number;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  token?: string | null;
  footer?: string;
  width?: 58 | 80;
}

export default function ReceiptPaper({
  storeName,
  address,
  phone,
  receiptNumber,
  orderNumber,
  date,
  cashierName,
  items,
  subtotal,
  discount = 0,
  tax = 0,
  total,
  paymentMethod,
  paymentStatus,
  token,
  footer,
  width = 80,
}: ReceiptPaperProps) {
  const isPaid = (paymentStatus ?? "").toUpperCase() === "PAID";
  const printWidth = `${width}mm`;

  return (
    <div className="flex justify-center">
      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media print {
              @page { size: ${printWidth} auto; margin: 0; }
              body { background: #fff !important; }
              body * { visibility: hidden !important; }
              .pos-receipt-paper, .pos-receipt-paper * { visibility: visible !important; }
              .pos-receipt-paper {
                position: absolute !important;
                left: 0 !important;
                top: 0 !important;
                width: ${printWidth} !important;
                max-width: ${printWidth} !important;
                margin: 0 !important;
                padding: 3mm !important;
                border: none !important;
                box-shadow: none !important;
                font-size: 10px !important;
              }
            }
          `,
        }}
      />
      <article
        className="pos-receipt-paper w-full bg-white p-5 font-mono text-[12px] leading-relaxed text-black"
        style={{ maxWidth: printWidth }}
      >
        <div className="text-center">
          <h2 className="text-base font-bold uppercase tracking-wide">{storeName}</h2>
          {address && <p className="mt-1 break-words">{address}</p>}
          {phone && <p>{phone}</p>}
          <div className="my-3 border-t border-dashed border-black" />
          <p className="font-bold">STRUK PEMBAYARAN</p>
        </div>

        <dl className="mt-3 space-y-0.5">
          <div className="flex justify-between gap-2">
            <dt>No. Struk</dt>
            <dd className="text-right font-semibold">{receiptNumber || "-"}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>No. Order</dt>
            <dd className="text-right break-all">{orderNumber}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Tanggal</dt>
            <dd className="text-right">{date}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Kasir</dt>
            <dd className="text-right">{cashierName || "-"}</dd>
          </div>
        </dl>

        <div className="my-3 border-t border-dashed border-black" />

        <ul className="space-y-2">
          {items.length === 0 && <li className="text-center">Tidak ada item</li>}
          {items.map((item, index) => (
            <li key={index}>
              <p className="font-semibold break-words">{item.name}</p>
              <div className="flex justify-between gap-2">
                <span>
                  {item.quantity} x {formatRupiah(item.unit_price)}
                </span>
                <span className="shrink-0">{formatRupiah(item.line_total)}</span>
              </div>
            </li>
          ))}
        </ul>

        <div className="my-3 border-t border-dashed border-black" />

        <dl className="space-y-0.5">
          <div className="flex justify-between gap-2">
            <dt>Subtotal</dt>
            <dd>{formatRupiah(subtotal)}</dd>
          </div>
          {discount > 0 && (
            <div className="flex justify-between gap-2">
              <dt>Diskon</dt>
              <dd>-{formatRupiah(discount)}</dd>
            </div>
          )}
          {tax > 0 && (
            <div className="flex justify-between gap-2">
              <dt>Pajak</dt>
              <dd>{formatRupiah(tax)}</dd>
            </div>
          )}
          <div className="mt-2 flex justify-between gap-2 border-t border-black pt-2 text-sm font-bold">
            <dt>TOTAL</dt>
            <dd>{formatRupiah(total)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Pembayaran</dt>
            <dd className="text-right">{paymentMethodLabel(paymentMethod)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Status</dt>
            <dd className="text-right font-semibold">
              {isPaid ? "LUNAS / PAID" : paymentStatusLabel(paymentStatus)}
            </dd>
          </div>
        </dl>

        {isPaid && (
          <p className="my-3 rounded border-2 border-black py-1 text-center text-sm font-bold uppercase tracking-widest">
            Lunas
          </p>
        )}

        {token && (
          <div className="my-3 break-all text-center">
            <div className="mx-auto mb-1 flex h-16 w-16 items-center justify-center border-2 border-black text-2xl font-bold">
              QR
            </div>
            <p className="text-[10px]">Verifikasi struk</p>
            <Link href={`/receipt/${token}`} className="underline">
              /receipt/{token}
            </Link>
          </div>
        )}

        <div className="my-3 border-t border-dashed border-black" />
        <p className="text-center">{footer || "Terima kasih telah berbelanja"}</p>
      </article>
    </div>
  );
}
