"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Halaman lama. Alur pemesanan sekarang memakai /products → /cart → /checkout
 * yang mendukung pilihan ambil di toko / dikirim dan pembayaran Xendit.
 */
export default function BelanjaPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/cart");
  }, [router]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 text-center">
      <div className="w-full max-w-sm space-y-3" aria-busy="true">
        <div className="ds-skeleton h-6 w-1/2 mx-auto" />
        <p className="ds-muted">Mengalihkan ke keranjang…</p>
      </div>
    </main>
  );
}
