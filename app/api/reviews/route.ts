import type { NextRequest } from "next/server";
import { z } from "zod";
import { getAdminClient } from "@/lib/supabase-server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";


const createReviewSchema = z.object({
  product_id: z.number().int().positive(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional().nullable(),
});

type Joined<T> = T | T[] | null | undefined;
function single<T>(value: Joined<T>): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export async function GET(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const raw = req.nextUrl.searchParams.get("product_id");
    if (!raw || !/^\d+$/.test(raw)) {
      throw new HttpError("product_id is required", 400);
    }
    const productId = Number(raw);
    if (!Number.isSafeInteger(productId)) throw new HttpError("product_id tidak valid", 400);

    // Join ke profiles memerlukan hak baca profil; gunakan service role.
    const admin = getAdminClient();
    const { data, error } = await admin
      .from("reviews")
      .select("id, product_id, rating, comment, created_at, profile:profiles(display_name)")
      .eq("product_id", productId)
      .eq("is_visible", true)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new HttpError(error.message, 500);

    const items = (data ?? []).map((review) => ({
      id: review.id,
      product_id: review.product_id,
      rating: review.rating,
      comment: review.comment,
      created_at: review.created_at,
      display_name: single<{ display_name: string }>(review.profile)?.display_name ?? null,
    }));
    return ok(items);
  })(request);
}

export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");
    const body = await parseBody(req, createReviewSchema);

    const { data, error } = await ctx.userClient
      .from("reviews")
      .insert({
        product_id: body.product_id,
        customer_id: ctx.userId,
        rating: body.rating,
        comment: body.comment ?? null,
      })
      .select("id, product_id, customer_id, rating, comment, is_visible, created_at")
      .single();
    if (error) {
      const status = error.code === "23505" ? 409 : error.code === "23503" ? 404 : 422;
      throw new HttpError(error.message, status);
    }

    return ok(data);
  })(request);
}
