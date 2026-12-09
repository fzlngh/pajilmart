import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { couponSchema } from "@/lib/validations";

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
  const ctx = await authorize(req, "admin.orders");
  const limit = intParam(req, "limit", 50, 1, 100);
  const offset = intParam(req, "offset", 0, 0, 1_000_000);

  const { data, error, count } = await ctx.admin
    .from("coupons")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw new HttpError(error.message, 500);

  return ok({ items: data ?? [], total: count ?? 0 });
});

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.settings");
  const body = await parseBody(req, couponSchema);

  const { data: row, error } = await ctx.admin
    .from("coupons")
    .insert({
      code: body.code.toUpperCase(),
      type: body.type,
      value: body.value,
      min_subtotal: body.min_subtotal ?? 0,
      max_discount: body.max_discount ?? null,
      usage_limit: body.usage_limit ?? null,
      starts_at: body.starts_at ?? null,
      ends_at: body.ends_at ?? null,
      is_active: body.is_active ?? true,
    })
    .select("*")
    .single();
  if (error || !row) throw new HttpError(error?.message ?? "Failed to create coupon", 400);

  return ok(row, {}, 201);
});
