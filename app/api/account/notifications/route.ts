import type { NextRequest } from "next/server";
import { z } from "zod";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";


const patchSchema = z.object({
  id: z.string().uuid().optional(),
  all: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");

    const { data, error } = await ctx.userClient
      .from("notifications")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new HttpError(error.message, 500);

    return ok(data ?? []);
  })(request);
}

export async function PATCH(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");
    const body = await parseBody(req, patchSchema);

    if (!body.id && !body.all) {
      throw new HttpError("id atau all wajib diisi", 400);
    }

    let query = ctx.userClient
      .from("notifications")
      .update({ is_read: true })
      .eq("user_id", ctx.userId);
    if (body.id) query = query.eq("id", body.id);

    const { data, error } = await query.select("id, is_read");
    if (error) throw new HttpError(error.message, 422);

    return ok({ ok: true, updated: data?.length ?? 0 });
  })(request);
}
