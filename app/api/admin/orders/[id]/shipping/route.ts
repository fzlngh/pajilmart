import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { shippingApprovalSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export const POST = withRoute(async (req: NextRequest, context: RouteContext) => {
  const ctx = await authorize(req, "admin.orders");
  const id = (await context.params).id;
  const body = await parseBody(req, shippingApprovalSchema);

  // approve_order_shipping memeriksa is_staff() dari auth.uid(), jadi RPC
  // dipanggil dengan sesi admin, bukan service role.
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
