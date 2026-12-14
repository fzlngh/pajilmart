import type { Role } from "@/lib/types";

export type Permission =
  | "admin.dashboard"
  | "admin.cashiers"
  | "admin.products"
  | "admin.inventory"
  | "admin.orders"
  | "admin.payments"
  | "admin.refunds"
  | "admin.reports"
  | "admin.audit"
  | "admin.settings"
  | "pos.terminal"
  | "pos.sessions"
  | "pos.transactions"
  | "pos.receipts"
  | "pos.shipping"
  | "store.catalog"
  | "store.cart"
  | "store.checkout"
  | "store.orders"
  | "store.account";

const MATRIX: Record<Role, ReadonlySet<Permission>> = {
  admin: new Set<Permission>([
    "admin.dashboard",
    "admin.cashiers",
    "admin.products",
    "admin.inventory",
    "admin.orders",
    "admin.payments",
    "admin.refunds",
    "admin.reports",
    "admin.audit",
    "admin.settings",
    "pos.terminal",
    "pos.sessions",
    "pos.transactions",
    "pos.receipts",
    "pos.shipping",
    "store.catalog",
    "store.checkout",
    "store.orders",
    "store.account",
  ]),
  kasir: new Set<Permission>([
    "pos.terminal",
    "pos.sessions",
    "pos.transactions",
    "pos.receipts",
    "pos.shipping",
    "store.catalog",
    "store.orders",
    "store.account",
  ]),
  user: new Set<Permission>([
    "store.catalog",
    "store.cart",
    "store.checkout",
    "store.orders",
    "store.account",
  ]),
};

export function hasPermission(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return MATRIX[role]?.has(permission) ?? false;
}

export function requirePermission(role: Role | null | undefined, permission: Permission): void {
  if (!hasPermission(role, permission)) {
    const error = new Error("Forbidden") as Error & { status?: number };
    error.status = 403;
    throw error;
  }
}

export function canAccessArea(role: Role | null | undefined, area: "admin" | "pos" | "store"): boolean {
  if (area === "admin") return role === "admin";
  if (area === "pos") return role === "admin" || role === "kasir";
  return Boolean(role);
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin / Owner",
  kasir: "Kasir",
  user: "Customer",
};

export function dashboardHref(role: Role | null | undefined): string {
  if (role === "admin") return "/admin/dashboard";
  if (role === "kasir") return "/kasir/terminal";
  return "/products";
}

/** Area kerja yang dipakai untuk memisahkan halaman per peran. */
export type AppArea = "admin" | "pos" | "store" | "public";

/** Menentukan area sebuah path. Halaman struk publik dapat diakses semua peran. */
export function areaForPath(path: string): AppArea {
  const clean = (path.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  if (clean === "/admin" || clean.startsWith("/admin/")) return "admin";
  if (
    clean === "/kasir" ||
    clean.startsWith("/kasir/") ||
    clean === "/pos" ||
    clean.startsWith("/pos/")
  ) {
    return "pos";
  }
  if (clean === "/receipt" || clean.startsWith("/receipt/")) return "public";
  return "store";
}

/** Apakah peran boleh membuka path yang diminta. */
export function canAccessPath(
  role: Role | null | undefined,
  path: string
): boolean {
  if (!role) return areaForPath(path) === "store" || areaForPath(path) === "public";
  const area = areaForPath(path);
  if (area === "public") return true;
  if (area === "admin") return role === "admin";
  if (area === "pos") return role === "admin" || role === "kasir";
  return role === "user";
}

/**
 * Menentukan tujuan setelah login. `next` hanya dipakai bila memang halaman
 * yang boleh dibuka oleh peran tersebut; selain itu kembali ke area peran.
 */
export function postLoginHref(
  role: Role | null | undefined,
  requested?: string | null
): string {
  if (
    requested &&
    requested.startsWith("/") &&
    !requested.startsWith("//") &&
    canAccessPath(role, requested)
  ) {
    return requested;
  }
  return dashboardHref(role);
}
