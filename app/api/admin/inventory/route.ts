import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError } from "@/lib/server/http";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

function intParam(req: NextRequest, name: string, fallback: number, min: number, max: number): number {
  const raw = req.nextUrl.searchParams.get(name);
  if (raw === null || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new HttpError(`${name} must be a number`, 400);
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export const GET = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.inventory");
  const limit = intParam(req, "limit", 24, 1, 100);
  const offset = intParam(req, "offset", 0, 0, 1_000_000);
  const lowOnly = req.nextUrl.searchParams.get("low_only") === "true";
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();

  const { data, error } = await ctx.admin
    .from("inventory")
    .select(
      "product_id, on_hand, reserved, updated_at, products(id, nama, sku, kategori, harga, is_active, min_stock, stok)"
    )
    .order("product_id", { ascending: true })
    .limit(10_000);
  if (error) throw new HttpError(error.message, 500);

  const rows = (data ?? []).filter((row) => {
    const product = Array.isArray(row.products) ? row.products[0] : row.products;
    if (!product) return false;
    if (q) {
      const haystack = `${product.nama ?? ""} ${product.sku ?? ""}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    if (lowOnly) {
      const available = Number(row.on_hand ?? 0) - Number(row.reserved ?? 0);
      if (available > Number(product.min_stock ?? 0)) return false;
    }
    return true;
  });

  return ok({
    items: rows.slice(offset, offset + limit),
    total: rows.length,
  });
});
