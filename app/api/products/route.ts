import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { productSchema } from "@/lib/validations";
import { getAnonClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

function intParam(req: NextRequest, name: string, fallback: number, min: number, max: number): number {
  const raw = req.nextUrl.searchParams.get(name);
  if (raw === null || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new HttpError(`${name} must be a number`, 400);
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function priceParam(req: NextRequest, name: string): number | null {
  const raw = req.nextUrl.searchParams.get(name);
  if (raw === null || raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new HttpError(`${name} must be a non-negative number`, 400);
  return Math.trunc(value);
}

// PostgREST `or()` uses commas/parentheses as syntax; strip them from user input.
function safeTerm(value: string): string {
  return value.replace(/[%_,()\\]/g, " ").trim();
}

export const GET = withRoute(async (req: NextRequest) => {
  const limit = intParam(req, "limit", 24, 1, 100);
  const offset = intParam(req, "offset", 0, 0, 1_000_000);
  const q = safeTerm(req.nextUrl.searchParams.get("q") ?? "");
  const kategori = req.nextUrl.searchParams.get("kategori")?.trim() ?? "";
  const categoryId = req.nextUrl.searchParams.get("category_id")?.trim() ?? "";
  const minPrice = priceParam(req, "min_price");
  const maxPrice = priceParam(req, "max_price");
  const activeRaw = req.nextUrl.searchParams.get("active");

  let query = getAnonClient().from("products").select("*", { count: "exact" });
  if (q) query = query.or(`nama.ilike.%${q}%,sku.ilike.%${q}%`);
  if (kategori) query = query.eq("kategori", kategori);
  if (categoryId) query = query.eq("category_id", categoryId);
  if (minPrice !== null) query = query.gte("harga", minPrice);
  if (maxPrice !== null) query = query.lte("harga", maxPrice);

  // Anonymous callers must not see archived products unless explicitly asked.
  if (activeRaw !== "all" && activeRaw !== "any") {
    const active = activeRaw === "false" || activeRaw === "0" ? false : true;
    query = query.eq("is_active", active);
  }

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw new HttpError(error.message, 500);

  return ok({ items: data ?? [], total: count ?? 0 });
});

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.products");
  const body = await parseBody(req, productSchema);

  const payload = {
    nama: body.nama,
    harga: body.harga,
    stok: body.stok ?? 0,
    kategori: body.kategori,
    category_id: body.category_id ?? null,
    foto_url: body.foto_url ?? null,
    sku: body.sku ?? null,
    barcode: body.barcode ?? null,
    description: body.description ?? null,
    weight_gram: body.weight_gram ?? 0,
    is_active: body.is_active ?? true,
    min_stock: body.min_stock ?? 0,
  };

  const { data: row, error } = await ctx.admin
    .from("products")
    .insert(payload)
    .select("*")
    .single();
  if (error?.code === "23505" && error.message.includes("products_nama_unique_idx")) {
    throw new HttpError("Nama produk sudah digunakan. Gunakan nama yang berbeda.", 409);
  }
  if (error || !row) throw new HttpError(error?.message ?? "Failed to create product", 400);

  // The DB trigger also ensures this row; upsert is idempotent if the trigger ran first.
  const { error: inventoryError } = await ctx.admin.from("inventory").upsert(
    { product_id: row.id, on_hand: payload.stok },
    { onConflict: "product_id" }
  );
  if (inventoryError) throw new HttpError(inventoryError.message, 500);

  await ctx.admin.from("audit_logs").insert({
    actor_id: ctx.userId,
    action: "product.create",
    entity: "products",
    entity_id: String(row.id),
    after_data: row,
  });

  return ok(row, {}, 201);
});
