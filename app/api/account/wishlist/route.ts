import type { NextRequest } from "next/server";
import { z } from "zod";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";


const productSchema = z.object({
  product_id: z.number().int().positive(),
});

type Joined<T> = T | T[] | null | undefined;
function single<T>(value: Joined<T>): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

type WishlistProduct = {
  id: number;
  nama: string;
  harga: number;
  foto_url: string | null;
  sku: string | null;
  stok: number;
} | null;

export async function GET(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");

    const { data: wishlist, error: wishlistError } = await ctx.admin
      .from("wishlists")
      .select("id")
      .eq("customer_id", ctx.userId)
      .maybeSingle();
    if (wishlistError) throw new HttpError(wishlistError.message, 500);
    if (!wishlist) return ok([]);

    const { data, error } = await ctx.admin
      .from("wishlist_items")
      .select("product_id, product:products(id, nama, harga, foto_url, sku, stok)")
      .eq("wishlist_id", wishlist.id)
      .order("created_at", { ascending: false });
    if (error) throw new HttpError(error.message, 500);

    const items = (data ?? []).map((item) => ({
      product_id: item.product_id,
      product: single<WishlistProduct>(item.product),
    }));
    return ok(items);
  })(request);
}

async function ensureWishlist(
  ctx: Awaited<ReturnType<typeof authorize>>
): Promise<string> {
  const { data: existing, error } = await ctx.admin
    .from("wishlists")
    .select("id")
    .eq("customer_id", ctx.userId)
    .maybeSingle();
  if (error) throw new HttpError(error.message, 500);
  if (existing) return existing.id;

  const { data: created, error: createError } = await ctx.admin
    .from("wishlists")
    .insert({ customer_id: ctx.userId })
    .select("id")
    .single();
  if (createError) throw new HttpError(createError.message, 500);
  return created.id;
}

export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");
    const body = await parseBody(req, productSchema);
    const wishlistId = await ensureWishlist(ctx);

    const { error } = await ctx.userClient.from("wishlist_items").upsert(
      { wishlist_id: wishlistId, product_id: body.product_id },
      { onConflict: "wishlist_id,product_id", ignoreDuplicates: true }
    );
    if (error) throw new HttpError(error.message, error.code === "23503" ? 404 : 422);

    return ok({ ok: true, product_id: body.product_id });
  })(request);
}

export async function DELETE(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");

    const queryId = req.nextUrl.searchParams.get("product_id");
    let productId: number;
    if (queryId !== null) {
      productId = Number(queryId);
    } else {
      const rawBody = await req.clone().text();
      const body = rawBody.trim()
        ? await parseBody(req, productSchema)
        : { product_id: NaN };
      productId = body.product_id;
    }
    if (!Number.isInteger(productId) || productId <= 0) {
      throw new HttpError("product_id tidak valid", 400);
    }

    const { data: wishlist, error: wishlistError } = await ctx.admin
      .from("wishlists")
      .select("id")
      .eq("customer_id", ctx.userId)
      .maybeSingle();
    if (wishlistError) throw new HttpError(wishlistError.message, 500);

    if (wishlist) {
      const { error } = await ctx.userClient
        .from("wishlist_items")
        .delete()
        .eq("wishlist_id", wishlist.id)
        .eq("product_id", productId);
      if (error) throw new HttpError(error.message, 500);
    }

    return ok({ ok: true, product_id: productId });
  })(request);
}
