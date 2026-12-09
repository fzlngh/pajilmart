"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, LayoutDashboard, LogOut, ShoppingCart, UserRound } from "lucide-react";
import { apiGet } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { CartItemRow } from "@/lib/types";
import { asArray, toNumber } from "@/components/store/utils";

const NAV = [
  { href: "/", label: "Beranda" },
  { href: "/products", label: "Produk" },
  { href: "/cart", label: "Keranjang" },
  { href: "/orders", label: "Pesanan" },
  { href: "/account/profile", label: "Akun" },
];

export function StoreHeader() {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const cartQuery = useQuery({
    queryKey: ["cart"],
    queryFn: () => apiGet<unknown>("/api/cart"),
    enabled: Boolean(user) && !loading,
  });

  const cartItems = asArray<CartItemRow>(cartQuery.data, ["items", "cart_items", "data"]);
  const cartCount = cartItems.reduce((sum, item) => sum + Math.max(0, toNumber(item.quantity)), 0);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      setMenuOpen(false);
      router.push("/");
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="Pajila — Beranda">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-sm font-bold text-white">P</span>
          <span className="ds-title text-xl text-slate-900">Pajila</span>
        </Link>

        <nav className="order-3 -mx-1 flex w-full gap-1 overflow-x-auto px-1 sm:order-none sm:mx-auto sm:w-auto sm:overflow-visible" aria-label="Navigasi utama">
          {NAV.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {item.label}
                {item.label === "Keranjang" && cartCount > 0 ? (
                  <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {cartCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {loading ? (
            <div className="ds-skeleton h-9 w-24" aria-label="Memuat akun" />
          ) : user ? (
            <div className="relative">
              <button
                type="button"
                className="ds-btn ds-btn-secondary ds-btn-sm"
                onClick={() => setMenuOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                <UserRound className="h-4 w-4" aria-hidden="true" />
                <span className="hidden max-w-28 truncate sm:inline">{user.nama}</span>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {menuOpen ? (
                <div className="absolute right-0 top-full mt-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg" role="menu">
                  <div className="border-b border-slate-100 px-3 py-2">
                    <p className="truncate text-sm font-semibold text-slate-800">{user.nama}</p>
                    <p className="truncate text-xs text-slate-500">@{user.username}</p>
                  </div>
                  <Link href="/account/profile" className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50" onClick={() => setMenuOpen(false)} role="menuitem">
                    <UserRound className="h-4 w-4" aria-hidden="true" /> Profil
                  </Link>
                  <Link href="/orders" className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50" onClick={() => setMenuOpen(false)} role="menuitem">
                    <ShoppingCart className="h-4 w-4" aria-hidden="true" /> Pesanan saya
                  </Link>
                  {user.level !== "user" ? (
                    <Link href="/dashboard" className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50" onClick={() => setMenuOpen(false)} role="menuitem">
                      <LayoutDashboard className="h-4 w-4" aria-hidden="true" /> Panel kerja
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 disabled:opacity-50"
                    onClick={() => void handleLogout()}
                    disabled={loggingOut}
                    role="menuitem"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" /> {loggingOut ? "Keluar..." : "Keluar"}
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <>
              <Link href="/login" className="ds-btn ds-btn-secondary ds-btn-sm">Masuk</Link>
              <Link href="/daftar" className="ds-btn ds-btn-primary ds-btn-sm">Daftar</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
