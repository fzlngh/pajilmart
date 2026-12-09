"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { LogOut, Menu, ShieldAlert, Store, X } from "lucide-react";
import { apiGet } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { dashboardHref, ROLE_LABELS } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { asRecord, pick, str } from "@/components/admin/data";

const NAV: ReadonlyArray<{ label: string; href: string }> = [
  { label: "Dashboard", href: "/admin/dashboard" },
  { label: "Produk", href: "/admin/products" },
  { label: "Inventaris", href: "/admin/inventory" },
  { label: "Pesanan", href: "/admin/orders" },
  { label: "Pembayaran", href: "/admin/payments" },
  { label: "Refund", href: "/admin/refunds" },
  { label: "Kupon", href: "/admin/coupons" },
  { label: "Kasir", href: "/admin/cashiers" },
  { label: "Sesi", href: "/admin/sessions" },
  { label: "Laporan", href: "/admin/reports" },
  { label: "Audit", href: "/admin/audit-logs" },
  { label: "Pengaturan", href: "/admin/settings" },
];

function storeNameFrom(raw: unknown): string {
  const rec = asRecord(raw);
  const name = str(pick(rec, "store_name", "storeName", "name")) ||
    str(pick(asRecord(rec.settings), "store_name", "storeName", "name")) ||
    str(pick(asRecord(rec.data), "store_name", "storeName", "name"));
  return name || "Pajila";
}

export default function AdminShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const isAdmin = !loading && user?.level === "admin";

  const settingsQuery = useQuery({
    queryKey: ["admin", "settings"],
    queryFn: () => apiGet<unknown>("/api/admin/settings"),
    enabled: isAdmin,
  });
  const storeName = settingsQuery.data ? storeNameFrom(settingsQuery.data) : "Pajila";

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="ds-skeleton h-8 w-48" />
      </div>
    );
  }

  if (user?.level !== "admin") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="ds-card max-w-md text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-red-500" />
          <h1 className="ds-title mt-4 text-xl">Akses ditolak</h1>
          <p className="ds-muted mt-2">
            Halaman ini hanya tersedia untuk Admin / Owner.
          </p>
          <Link
            className="ds-btn ds-btn-primary mt-5 inline-flex"
            href={dashboardHref((user?.level ?? null) as Role | null)}
          >
            Kembali ke dashboard
          </Link>
        </div>
      </div>
    );
  }

  async function handleLogout() {
    await logout();
    router.replace("/login");
  }

  function renderNav(compact = false) {
    return (
      <nav className={compact ? "space-y-1" : "flex-1 space-y-1 overflow-y-auto p-3"}>
        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMenuOpen(false)}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                active
                  ? "bg-blue-50 font-semibold text-blue-700"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
              aria-current={active ? "page" : undefined}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-blue-600" : "bg-slate-300"}`} />
              {item.label}
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <div className="flex min-h-screen">
        <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
          <div className="border-b border-slate-100 p-5">
            <Link href="/admin/dashboard" className="flex items-center gap-2">
              <Store className="h-5 w-5 text-blue-600" />
              <span className="ds-title truncate text-base">{storeName}</span>
            </Link>
            <p className="ds-muted mt-1">Panel Admin / Owner</p>
          </div>
          {renderNav()}
          <div className="border-t border-slate-100 p-4 text-xs text-slate-400">
            hak akses penuh · tersinkron dengan Supabase
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                className="ds-btn ds-btn-secondary ds-btn-sm lg:hidden"
                onClick={() => setMenuOpen((open) => !open)}
                aria-label={menuOpen ? "Tutup menu" : "Buka menu"}
              >
                {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
              <div className="min-w-0">
                <p className="ds-muted text-[11px] uppercase tracking-wider">Toko</p>
                <p className="ds-title truncate text-base">{storeName}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="hidden text-right sm:block">
                <p className="truncate text-sm font-semibold text-slate-800">{user.nama}</p>
                <p className="ds-muted text-xs">{ROLE_LABELS[user.level] ?? user.level}</p>
              </div>
              <button
                type="button"
                className="ds-btn ds-btn-secondary ds-btn-sm"
                onClick={handleLogout}
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Keluar</span>
              </button>
            </div>
          </header>

          {menuOpen ? (
            <div className="border-b border-slate-200 bg-white p-3 lg:hidden">{renderNav(true)}</div>
          ) : null}

          <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">{children}</main>
        </div>
      </div>
    </div>
  );
}
