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
  if (role === "kasir") return "/pos/terminal";
  return "/products";
}
