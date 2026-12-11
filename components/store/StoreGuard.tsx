"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { dashboardHref } from "@/lib/permissions";

/**
 * Menjaga halaman toko (customer) tetap untuk customer.
 * Admin dan kasir otomatis dialihkan ke area kerjanya masing-masing.
 */
export default function StoreGuard({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const isStaff = !loading && Boolean(user) && user?.level !== "user";
  const target = user ? dashboardHref(user.level) : "/products";

  useEffect(() => {
    if (isStaff) router.replace(target);
  }, [isStaff, target, router]);

  if (loading || isStaff) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm space-y-3" aria-busy="true" aria-label="Mengalihkan halaman">
          <div className="ds-skeleton mx-auto h-6 w-1/2" />
          <div className="ds-skeleton mx-auto h-4 w-3/4" />
          <p className="ds-muted text-center">
            {isStaff ? "Mengalihkan ke area kerja…" : "Memuat halaman…"}
          </p>
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
