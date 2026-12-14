import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { shippingApprovalSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export const POST = withRoute(async (req: NextRequest, context: RouteContext) => {
  const ctx = await authorize(req, "pos.shipping");

  if (ctx.role === "kasir") {
    const { data: session, error: sessionError } = await ctx.admin
      .from("cashier_sessions")
      .select("id")
      .eq("cashier_id", ctx.userId)
      .eq("status", "OPEN")
      .maybeSingle();
    if (sessionError) throw new HttpError(sessionError.message, 500);
    if (!session) throw new HttpError("Sesi kasir aktif diperlukan untuk menyetujui pengiriman.", 409);
  }

  const id = (await context.params).id;
  const body = await parseBody(req, shippingApprovalSchema);
  const { data, error } = await ctx.userClient.rpc("approve_order_shipping", {
    p_order_id: id,
    p_distance_km: body.distance_km,
  });
  if (error) {
    const status =
      error.code === "42501" ? 403 : error.code === "P0002" ? 404 : 422;
    throw new HttpError(error.message, status);
  }

  return ok(data);
});
