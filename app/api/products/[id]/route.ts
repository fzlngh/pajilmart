import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { productSchema } from "@/lib/validations";
import { getAnonClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

async function idFromRequest(context: RouteContext): Promise<string> {
  return (await context.params).id;
}

function parseProductId(raw: string): number {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError("Invalid product id", 400);
  return id;
}

export const GET = withRoute(async (req: NextRequest, context: RouteContext) => {
  const id = parseProductId(await idFromRequest(context));
  const client = getAnonClient();

  const { data: product, error } = await client
    .from("products")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new HttpError(error.message, 500);
  if (!product) throw new HttpError("Product not found", 404);

  const [variantsResult, imagesResult] = await Promise.all([
    client
      .from("product_variants")
      .select("id, name, sku, price_adjustment, is_active")
      .eq("product_id", id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    client
      .from("product_images")
      .select("id, path, position")
      .eq("product_id", id)
      .order("position", { ascending: true }),
  ]);
  if (variantsResult.error) throw new HttpError(variantsResult.error.message, 500);
  if (imagesResult.error) throw new HttpError(imagesResult.error.message, 500);

  return ok({
    ...product,
    variants: variantsResult.data ?? [],
    images: imagesResult.data ?? [],
  });
});

export const PATCH = withRoute(async (req: NextRequest, context: RouteContext) => {
  const ctx = await authorize(req, "admin.products");
  const id = parseProductId(await idFromRequest(context));
  const patch = await parseBody(req, productSchema.partial());

  const { data: before, error: lookupError } = await ctx.admin
    .from("products")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (lookupError) throw new HttpError(lookupError.message, 500);
  if (!before) throw new HttpError("Product not found", 404);

  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) payload[key] = value;
  }
  if (Object.keys(payload).length === 0) throw new HttpError("No product fields to update", 400);

  const { data: row, error } = await ctx.admin
    .from("products")
    .update(payload)
    .eq("id", id)
    .select("*")
    .single();
  if (error?.code === "23505" && error.message.includes("products_nama_unique_idx")) {
    throw new HttpError("Nama produk sudah digunakan. Gunakan nama yang berbeda.", 409);
  }
  if (error || !row) throw new HttpError(error?.message ?? "Failed to update product", 400);

  await ctx.admin.from("audit_logs").insert({
    actor_id: ctx.userId,
    action: "product.update",
    entity: "products",
    entity_id: String(id),
    before_data: before,
    after_data: row,
  });

  return ok(row);
});

export const DELETE = withRoute(async (req: NextRequest, context: RouteContext) => {
  const ctx = await authorize(req, "admin.products");
  const id = parseProductId(await idFromRequest(context));

  const { data: before, error: lookupError } = await ctx.admin
    .from("products")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (lookupError) throw new HttpError(lookupError.message, 500);
  if (!before) throw new HttpError("Product not found", 404);

  const { data: row, error } = await ctx.admin
    .from("products")
    .update({ is_active: false })
    .eq("id", id)
    .select("*")
    .single();
  if (error || !row) throw new HttpError(error?.message ?? "Failed to archive product", 400);

  await ctx.admin.from("audit_logs").insert({
    actor_id: ctx.userId,
    action: "product.archive",
    entity: "products",
    entity_id: String(id),
    before_data: before,
    after_data: row,
  });

  return ok(row);
});
