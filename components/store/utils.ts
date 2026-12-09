import { ApiError } from "@/lib/api";
import type {
  AddressRow,
  CategoryRow,
  OrderRow,
  ProductRow,
  ProductVariantRow,
} from "@/lib/types";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Accepts both bare arrays and the common { items: [...] } API envelopes. */
export function asArray<T>(
  value: unknown,
  keys: string[] = ["items", "products", "results", "data", "orders", "addresses", "reviews", "wishlist"]
): T[] {
  if (Array.isArray(value)) return value as T[];
  if (isRecord(value)) {
    for (const key of keys) {
      const candidate = value[key];
      if (Array.isArray(candidate)) return candidate as T[];
    }
  }
  return [];
}

export function asProductList(value: unknown): ProductRow[] {
  return asArray<ProductRow>(value, ["items", "products", "results", "data"]);
}

export function asCategoryList(value: unknown): CategoryRow[] {
  return asArray<CategoryRow>(value, ["items", "categories", "data"]);
}

export function asOrderList(value: unknown): OrderRow[] {
  return asArray<OrderRow>(value, ["items", "orders", "data"]);
}

export function asAddressList(value: unknown): AddressRow[] {
  return asArray<AddressRow>(value, ["items", "addresses", "data"]);
}

export function asVariantList(value: unknown): ProductVariantRow[] {
  return asArray<ProductVariantRow>(value, ["items", "variants", "data"]);
}

export function totalFrom(value: unknown): number | null {
  if (!isRecord(value)) return null;
  for (const key of ["total", "count", "total_count", "totalItems"]) {
    const candidate = value[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
    if (typeof candidate === "string" && /^\d+$/.test(candidate)) return Number(candidate);
  }
  const meta = value.meta;
  if (isRecord(meta)) {
    for (const key of ["total", "count"]) {
      const candidate = meta[key];
      if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
    }
  }
  return null;
}

export function toNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function errorMessage(error: unknown, fallback = "Terjadi kesalahan. Silakan coba lagi."): string {
  if (error instanceof ApiError) return error.message || fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export function pickString(value: unknown, keys: string[]): string {
  if (isRecord(value)) {
    for (const key of keys) {
      const candidate = value[key];
      if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
      if (typeof candidate === "number") return String(candidate);
    }
  }
  return "";
}

export function pickId(value: unknown, keys: string[]): string {
  if (isRecord(value)) {
    for (const key of keys) {
      const candidate = value[key];
      if (typeof candidate === "string" && candidate) return candidate;
      if (typeof candidate === "number") return String(candidate);
    }
  }
  return "";
}
