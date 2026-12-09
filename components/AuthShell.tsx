import Link from "next/link";
import type { ReactNode } from "react";
import { ShieldCheck, ShoppingBag, Store } from "lucide-react";

/**
 * Shared shell for the sign-in / sign-up screens so both match the rest of
 * the store and admin design system.
 */
export default function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <main className="flex min-h-screen flex-col bg-slate-50 lg:flex-row">
      <section className="relative hidden flex-col justify-between bg-gradient-to-br from-blue-600 to-indigo-700 p-10 text-white lg:flex lg:w-[44%]">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Pajila — Beranda">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-lg font-bold backdrop-blur">
            P
          </span>
          <span className="ds-title text-2xl">Pajila</span>
        </Link>

        <div className="max-w-md">
          <h2 className="ds-title text-4xl leading-tight">
            Satu platform untuk toko, kasir, dan pelanggan.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-blue-100">
            Kelola produk, pantau stok, proses pesanan online maupun di toko, dan
            terima pembayaran melalui Xendit — semuanya dalam satu akun.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-blue-50">
            <li className="flex items-center gap-3">
              <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
              Belanja online dengan pilihan ambil di toko atau dikirim
            </li>
            <li className="flex items-center gap-3">
              <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
              Terminal kasir dengan sesi dan struk digital
            </li>
            <li className="flex items-center gap-3">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              Hak akses terpisah untuk admin, kasir, dan customer
            </li>
          </ul>
        </div>

        <p className="text-xs text-blue-200">© {new Date().getFullYear()} Pajila — Integrated Commerce</p>
      </section>

      <section className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-8 flex items-center justify-center gap-2 lg:hidden" aria-label="Pajila — Beranda">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-sm font-bold text-white">
              P
            </span>
            <span className="ds-title text-xl text-slate-900">Pajila</span>
          </Link>

          <div className="ds-card p-6 sm:p-8">
            <h1 className="ds-title text-2xl text-slate-900">{title}</h1>
            <p className="ds-muted mt-1">{description}</p>
            <div className="mt-6">{children}</div>
          </div>

          <div className="mt-5 text-center text-sm text-slate-600">{footer}</div>
        </div>
      </section>
    </main>
  );
}
