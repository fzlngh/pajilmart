// Defensive parsing helpers for admin API responses.
// The admin API may return a bare array or a wrapped object; these helpers
// keep the UI stable while the API routes are being wired up.

export type JsonRecord = Record<string, unknown>;

export function asRecord(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

export function asArray(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}

export function str(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

export function num(value: unknown, fallback = 0): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : fallback;
}

export function bool(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1 || value === "1") return true;
  if (value === "false" || value === 0 || value === "0") return false;
  return fallback;
}

export function pick(record: JsonRecord, ...keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key];
  }
  return undefined;
}

export function extractList(raw: unknown, ...keys: string[]): JsonRecord[] {
  const direct = asArray(raw);
  if (direct.length > 0) return direct;

  const rec = asRecord(raw);
  for (const key of keys) {
    const value = rec[key];
    const list = asArray(value);
    if (list.length > 0) return list;
    const nested = asArray(pick(asRecord(value), "items", "rows", "data", "logs"));
    if (nested.length > 0) return nested;
  }

  const data = asRecord(rec.data);
  for (const key of keys) {
    const list = asArray(data[key]);
    if (list.length > 0) return list;
  }
  return [];
}

export function extractRecord(raw: unknown, ...keys: string[]): JsonRecord {
  const rec = asRecord(raw);
  for (const key of keys) {
    const nested = asRecord(rec[key]);
    if (Object.keys(nested).length > 0) return nested;
  }
  const data = asRecord(rec.data);
  for (const key of keys) {
    const nested = asRecord(data[key]);
    if (Object.keys(nested).length > 0) return nested;
  }
  return Object.keys(data).length > 0 ? data : rec;
}

// ---------- Products ----------
export interface AdminProduct {
  id: number | string;
  category_id: string | null;
  nama: string;
  harga: number;
  stok: number;
  kategori: string;
  foto_url: string | null;
  sku: string;
  barcode: string;
  description: string;
  weight_gram: number;
  is_active: boolean;
  min_stock: number;
}

export function parseProduct(row: JsonRecord): AdminProduct {
  return {
    id: num(pick(row, "id", "product_id"), 0),
    category_id: str(pick(row, "category_id")) || null,
    nama: str(pick(row, "nama", "name", "product_name"), "Produk"),
    harga: num(pick(row, "harga", "price"), 0),
    stok: num(pick(row, "stok", "stock", "on_hand"), 0),
    kategori: str(pick(row, "kategori", "category", "category_name"), "-"),
    foto_url: str(pick(row, "foto_url", "photo_url", "image_url")) || null,
    sku: str(pick(row, "sku")),
    barcode: str(pick(row, "barcode")),
    description: str(pick(row, "description", "deskripsi")),
    weight_gram: num(pick(row, "weight_gram", "weight"), 0),
    is_active: bool(pick(row, "is_active", "active"), true),
    min_stock: num(pick(row, "min_stock", "minimum_stock"), 0),
  };
}

export function parseProducts(raw: unknown): AdminProduct[] {
  return extractList(raw, "products", "items", "rows").map(parseProduct);
}

// ---------- Reports ----------
export interface ReportSummary {
  revenue: number;
  orders: number;
  customers: number;
  products: number;
  pendingPayments: number;
  cancelled: number;
  aov: number | null;
  refundRate: number | null;
}

export interface ReportPoint {
  date: string;
  revenue: number;
  orders: number;
}

export interface ReportTopProduct {
  name: string;
  quantity: number;
  revenue: number;
}

export interface ReportChannel {
  channel: string;
  revenue: number;
  orders: number;
}

export interface ReportData {
  summary: ReportSummary;
  daily: ReportPoint[];
  topProducts: ReportTopProduct[];
  lowStock: AdminProduct[];
  recentOrders: JsonRecord[];
  channels: ReportChannel[];
}

export function parseReport(raw: unknown): ReportData {
  const rec = asRecord(raw);
  const summary = extractRecord(raw, "summary", "kpis", "stats");
  const lowStockRaw = extractList(pick(rec, "low_stock", "lowStock", "stock_alerts", "alerts"), "low_stock", "items");
  const recentRaw = extractList(pick(rec, "recent_orders", "recentOrders", "recent_transactions", "transactions"), "recent_orders", "orders");
  const channelsRaw = extractList(pick(rec, "by_channel", "channels", "revenue_by_channel", "channel_summary"), "channels", "items");

  const daily = extractList(pick(rec, "daily", "series", "chart", "revenue_by_day", "daily_revenue", "trend"), "daily", "points", "items").map((row) => ({
    date: str(pick(row, "date", "day", "label", "bucket"), "-"),
    revenue: num(pick(row, "revenue", "amount", "total", "gross_revenue"), 0),
    orders: num(pick(row, "orders", "order_count", "count", "transactions"), 0),
  }));

  const topProducts = extractList(pick(rec, "top_products", "topProducts", "best_sellers"), "top_products", "items").map((row) => ({
    name: str(pick(row, "name", "product_name", "nama"), "Produk"),
    quantity: num(pick(row, "quantity", "qty", "sold", "units"), 0),
    revenue: num(pick(row, "revenue", "total", "amount", "gross_revenue"), 0),
  }));

  const channels = channelsRaw.map((row) => ({
    channel: str(pick(row, "channel", "name", "label"), "-"),
    revenue: num(pick(row, "revenue", "amount", "total"), 0),
    orders: num(pick(row, "orders", "count", "order_count"), 0),
  }));

  return {
    summary: {
      revenue: num(pick(summary, "revenue", "total_revenue", "gross_revenue", "omzet"), 0),
      orders: num(pick(summary, "orders", "total_orders", "order_count"), 0),
      customers: num(pick(summary, "customers", "total_customers", "customer_count"), 0),
      products: num(pick(summary, "products", "total_products", "product_count"), 0),
      pendingPayments: num(pick(summary, "pending_payments", "pendingPayments", "pending"), 0),
      cancelled: num(pick(summary, "cancelled", "canceled", "cancelled_orders"), 0),
      aov: optionalNum(pick(summary, "aov", "average_order_value", "avg_order_value")),
      refundRate: optionalNum(pick(summary, "refund_rate", "refundRate")),
    },
    daily,
    topProducts,
    lowStock: lowStockRaw.map(parseProduct),
    recentOrders: recentRaw,
    channels,
  };
}

function optionalNum(value: unknown): number | null {
  const parsed = num(value, Number.NaN);
  return Number.isFinite(parsed) ? parsed : null;
}
