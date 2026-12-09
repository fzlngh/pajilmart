// Shared client-side helpers for the POS area.
// Data returned by the API is normalised defensively so the UI keeps working
// while the API routes are being wired up.

import type {
  CashierSessionRow,
  OrderItemRow,
  OrderRow,
  ProductRow,
  StoreSettings,
} from "@/lib/types";

export const POS_SESSION_KEY = ["pos", "session"] as const;
export const POS_TRANSACTIONS_KEY = ["pos", "transactions"] as const;

export type PosPaymentMethod = "cash" | "xendit";

export interface CartLine {
  product_id: number;
  variant_id: string | null;
  quantity: number;
  product: ProductRow;
  unit_price: number;
}

export interface CashMovement {
  id: string;
  session_id: string;
  type: "in" | "out";
  amount: number;
  reason: string | null;
  created_at: string;
}

export interface PosSession extends CashierSessionRow {
  movements?: CashMovement[];
}

export interface PosTransaction {
  id: string;
  order_number: string;
  created_at: string;
  cashier_name: string | null;
  items_count: number;
  grand_total: number;
  payment_method: string | null;
  payment_status: string;
}

export interface PosTransactionResult {
  orderId: string;
  orderNumber: string;
  token: string;
  invoiceUrl: string;
}

export interface PosOrderView {
  order: OrderRow;
  items: OrderItemRow[];
  cashierName: string | null;
  receiptNumber: string | null;
  token: string | null;
  paymentMethod: string | null;
}

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asArray<T>(value: unknown, keys: string[] = []): T[] {
  if (Array.isArray(value)) return value as T[];
  if (isDict(value)) {
    for (const key of keys) {
      const nested = value[key];
      if (Array.isArray(nested)) return nested as T[];
    }
  }
  return [];
}

export function pickString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

export function pickNumber(...values: unknown[]): number {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return 0;
}

export function normalizeProducts(value: unknown): ProductRow[] {
  return asArray<ProductRow>(value, ["products", "items", "data"]).filter(
    (item): item is ProductRow => isDict(item) && typeof item.id === "number"
  );
}

export function normalizeSession(value: unknown): PosSession | null {
  if (Array.isArray(value)) return normalizeSession(value[0]);
  if (!isDict(value)) return null;
  const session = isDict(value.session) ? value.session : value;
  if (typeof session.id !== "string") return null;
  return session as unknown as PosSession;
}

export function normalizeMovements(
  value: unknown,
  session: PosSession | null
): CashMovement[] {
  const list = asArray<CashMovement>(value, ["movements", "items", "data"]);
  if (list.length > 0) return list;
  return Array.isArray(session?.movements) ? session.movements : [];
}

export function normalizeTransactions(value: unknown): PosTransaction[] {
  return asArray<Dict>(value, ["orders", "transactions", "items", "data"]).map(
    (raw) => {
      const payment = isDict(raw.payment) ? raw.payment : null;
      const cashier = isDict(raw.cashier) ? raw.cashier : null;
      const items = Array.isArray(raw.order_items) ? raw.order_items.length : 0;
      return {
        id: pickString(raw.id, raw.order_id),
        order_number: pickString(raw.order_number, raw.number, raw.id),
        created_at: pickString(raw.created_at, raw.createdAt),
        cashier_name:
          pickString(
            raw.cashier_name,
            raw.cashier_display_name,
            cashier?.display_name,
            cashier?.nama
          ) || (typeof raw.cashier_id === "string" ? raw.cashier_id : null),
        items_count: pickNumber(raw.items_count, raw.item_count, raw.total_items, items),
        grand_total: pickNumber(raw.grand_total, raw.total, raw.total_amount),
        payment_method: pickString(raw.payment_method, payment?.payment_method, raw.provider, raw.channel) || null,
        payment_status: pickString(raw.payment_status, payment?.payment_status) || "PENDING",
      };
    }
  );
}

export function normalizeSettings(value: unknown): StoreSettings {
  const settings = isDict(value)
    ? isDict(value.settings)
      ? value.settings
      : value
    : {};
  return {
    store_name: pickString(settings.store_name) || "Pajila",
    address: pickString(settings.address),
    phone: pickString(settings.phone),
    email: pickString(settings.email),
    tax_percent: pickNumber(settings.tax_percent),
    service_fee: pickNumber(settings.service_fee),
    shipping_flat: pickNumber(settings.shipping_flat),
    currency: pickString(settings.currency) || "IDR",
    receipt_footer: pickString(settings.receipt_footer) || "Terima kasih telah berbelanja di Pajila",
    pickup_enabled: settings.pickup_enabled !== false,
    delivery_enabled: settings.delivery_enabled === true,
  };
}

export function normalizeTransactionResult(value: unknown): PosTransactionResult {
  const root = isDict(value) ? value : {};
  const order = isDict(root.order) ? root.order : root;
  const payment = isDict(root.payment) ? root.payment : null;
  return {
    orderId: pickString(root.order_id, order.id, root.id),
    orderNumber: pickString(root.order_number, order.order_number),
    token: pickString(
      root.token,
      root.snap_token,
      root.payment_token,
      order.token,
      payment?.token
    ),
    invoiceUrl: pickString(root.invoice_url, root.payment_url, order.invoice_url),
  };
}

export function normalizeOrder(value: unknown): PosOrderView {
  const root = isDict(value) ? value : {};
  const order = (isDict(root.order) ? root.order : isDict(root.data) ? root.data : root) as Dict;
  const receipt = isDict(root.receipt)
    ? root.receipt
    : isDict(order.receipt)
      ? order.receipt
      : null;
  const cashier = isDict(order.cashier) ? order.cashier : null;
  const payment = isDict(order.payment) ? order.payment : isDict(root.payment) ? root.payment : null;
  return {
    order: order as unknown as OrderRow,
    items: asArray<OrderItemRow>(order.order_items ?? root.items, ["items", "order_items", "data"]),
    cashierName:
      pickString(
        receipt?.cashier_name,
        order.cashier_name,
        root.cashier_name,
        cashier?.display_name,
        cashier?.nama
      ) || null,
    receiptNumber: pickString(receipt?.receipt_number, order.receipt_number, root.receipt_number) || null,
    token:
      pickString(
        receipt?.public_token,
        order.public_token,
        order.receipt_token,
        root.public_token,
        root.token
      ) || null,
    paymentMethod:
      pickString(order.payment_method, root.payment_method, payment?.payment_method) || null,
  };
}

export function paymentMethodLabel(method: string | null | undefined): string {
  const value = (method ?? "").toLowerCase();
  if (value === "cash" || value === "tunai") return "Tunai";
  if (value === "xendit" || value === "midtrans") return "Digital (Xendit)";
  if (value === "qris") return "QRIS";
  if (value === "other") return "Lainnya";
  return method || "-";
}

export function paymentStatusLabel(status: string | null | undefined): string {
  const value = (status ?? "").toUpperCase();
  if (value === "PAID") return "LUNAS";
  if (value === "PENDING") return "MENUNGGU";
  if (value === "EXPIRED") return "KEDALUWARSA";
  if (value === "FAILED") return "GAGAL";
  if (value === "CANCELLED") return "DIBATALKAN";
  if (value === "REFUNDED") return "DIKEMBALIKAN";
  return status || "MENUNGGU";
}

export function paymentStatusClass(status: string | null | undefined): string {
  const value = (status ?? "").toUpperCase();
  if (value === "PAID") return "ds-badge ds-badge-green";
  if (value === "PENDING") return "ds-badge ds-badge-amber";
  if (value === "FAILED" || value === "EXPIRED" || value === "CANCELLED") return "ds-badge ds-badge-red";
  return "ds-badge ds-badge-blue";
}

/** Parse a rupiah text field (digits / separators) into an integer amount. */
export function cartKey(productId: number, variantId: string | null): string {
  return `${productId}:${variantId ?? ""}`;
}

export function parseRupiahInput(value: string): number {
  const digits = value.replace(/[^\d]/g, "");
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : 0;
}
