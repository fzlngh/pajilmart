"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { LogOut, ReceiptText, ScanLine, Settings2, Store, Truck } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { apiGet } from "@/lib/api";
import { canAccessArea, dashboardHref, ROLE_LABELS } from "@/lib/permissions";
import { normalizeSession, POS_SESSION_KEY } from "@/components/pos/pos-shared";

const NAV = [
  { href: "/kasir/terminal", label: "Terminal", icon: ScanLine },
  { href: "/kasir/transaksi", label: "Transaksi", icon: ReceiptText },
  { href: "/kasir/pengiriman", label: "Pengiriman", icon: Truck },
  { href: "/kasir/struk", label: "Struk", icon: Store },
  { href: "/kasir/sesi", label: "Sesi", icon: Settings2 },
] as const;

interface PosShellProps {
  children: ReactNode;
  title?: string;
  description?: string;
  actions?: ReactNode;
}

export default function PosShell({ children, title, description, actions }: PosShellProps) {
  const { user, loading, logout, authError } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const allowed = Boolean(user && canAccessArea(user.level, "pos"));

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (!allowed) router.replace(dashboardHref(user.level));
  }, [loading, user, allowed, router]);

  const sessionQuery = useQuery({
    queryKey: POS_SESSION_KEY,
    queryFn: () => apiGet<unknown>("/api/pos/sessions"),
    enabled: allowed,
    staleTime: 20_000,
    retry: 1,
  });

  const session = normalizeSession(sessionQuery.data);
  const isOpen = session?.status === "OPEN";
  const shippingQuery = useQuery({
    queryKey: ["pos", "shipping-approvals"],
    queryFn: () => apiGet<unknown>("/api/pos/shipping-approvals"),
    enabled: allowed && isOpen,
    refetchInterval: 30_000,
    retry: 1,
  });
  const shippingRows =
    shippingQuery.data &&
    typeof shippingQuery.data === "object" &&
    "items" in shippingQuery.data &&
    Array.isArray(shippingQuery.data.items)
      ? shippingQuery.data.items
      : [];
  const sessionLabel = sessionQuery.isLoading
    ? "Memuat sesi..."
    : sessionQuery.isError
      ? "Status sesi tidak diketahui"
      : isOpen
        ? "Sesi kasir aktif"
        : "Belum ada sesi aktif";

  if (loading || !allowed || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4">
        <div className="w-full max-w-md space-y-3">
          <div className="ds-skeleton h-12 w-full" />
          <div className="ds-skeleton h-4 w-2/3" />
          <div className="ds-skeleton h-40 w-full" />
          <p className="ds-muted text-center">
            {authError ?? "Memeriksa izin akses POS..."}
          </p>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 lg:px-6">
          <Link href="/kasir/terminal" className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-lg font-bold text-white">
              P
            </span>
            <span className="ds-title text-lg">POS Pajila</span>
          </Link>

          <nav className="order-3 flex w-full items-center gap-1 overflow-x-auto lg:order-none lg:w-auto">
            {NAV.map((item) => {
              const active = pathname?.startsWith(item.href) ?? false;
              const Icon = item.icon;
              const isShippingLink = item.href === "/kasir/pengiriman";
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition ${
                    active
                      ? "bg-emerald-50 text-emerald-700"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                  {isShippingLink && shippingRows.length > 0 ? (
                    <span
                      className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700"
                      aria-label={`${shippingRows.length} pesanan pengiriman menunggu`}
                    >
                      {shippingRows.length}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-slate-800">{user.nama}</p>
              <p className="ds-muted text-xs">{ROLE_LABELS[user.level] ?? user.level}</p>
            </div>
            <span
              className={`ds-badge ${
                isOpen ? "ds-badge-green" : "ds-badge-amber"
              }`}
              title={sessionLabel}
            >
              <span
                className={`mr-1.5 inline-block h-2 w-2 rounded-full ${
                  isOpen ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              <span className="hidden sm:inline">{sessionLabel}</span>
              <span className="sm:hidden">{isOpen ? "Aktif" : "Tutup"}</span>
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              className="ds-btn ds-btn-secondary ds-btn-sm"
              title="Keluar"
              aria-label="Keluar"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] px-4 py-5 lg:px-6 lg:py-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            {title && <h1 className="ds-title text-2xl">{title}</h1>}
            {description && <p className="ds-muted mt-1">{description}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            <Link href={dashboardHref(user.level)} className="ds-btn ds-btn-secondary ds-btn-sm">
              Kembali ke Dashboard
            </Link>
          </div>
        </div>

        {authError && (
          <p role="alert" className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">
            {authError}
          </p>
        )}

        {children}
      </main>
    </div>
  );
}
