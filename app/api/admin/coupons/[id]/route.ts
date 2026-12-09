import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { couponSchema } from "@/lib/validations";
import { z } from "zod";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const patchSchema = couponSchema.partial().extend({
  is_active: z.boolean().optional(),
});

async function idFromRequest(context: RouteContext): Promise<string> {
  return (await context.params).id;
}

export const PATCH = withRoute(async (req: NextRequest, context: RouteContext) => {
  const ctx = await authorize(req, "admin.settings");
  const id = await idFromRequest(context);
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) throw new HttpError("ID kupon tidak valid", 400);

  const body = await parseBody(req, patchSchema);
  const patch: Record<string, unknown> = {};
  if (body.code !== undefined) patch.code = body.code.toUpperCase();
  if (body.type !== undefined) patch.type = body.type;
  if (body.value !== undefined) patch.value = body.value;
  if (body.min_subtotal !== undefined) patch.min_subtotal = body.min_subtotal;
  if (body.max_discount !== undefined) patch.max_discount = body.max_discount;
  if (body.usage_limit !== undefined) patch.usage_limit = body.usage_limit;
  if (body.starts_at !== undefined) patch.starts_at = body.starts_at;
  if (body.ends_at !== undefined) patch.ends_at = body.ends_at;
  if (body.is_active !== undefined) patch.is_active = body.is_active;

  if (Object.keys(patch).length === 0) throw new HttpError("Tidak ada perubahan kupon", 400);

  const { data: before, error: lookupError } = await ctx.admin
    .from("coupons")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (lookupError) throw new HttpError(lookupError.message, 500);
  if (!before) throw new HttpError("Kupon tidak ditemukan", 404);

  const { data: row, error } = await ctx.admin
    .from("coupons")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error || !row) throw new HttpError(error?.message ?? "Gagal memperbarui kupon", 400);

  await ctx.admin.from("audit_logs").insert({
    actor_id: ctx.userId,
    action: "coupon.update",
    entity: "coupons",
    entity_id: id,
    before_data: before,
    after_data: row,
  });

  return ok(row);
});
