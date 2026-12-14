import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export const POST = withRoute(async (req: NextRequest, context: RouteContext) => {
  const ctx = await authorize(req, "store.orders");
  if (ctx.role !== "user") throw new HttpError("Hanya pelanggan yang dapat mengonfirmasi penerimaan.", 403);
  const { id } = await context.params;
  const { data, error } = await ctx.userClient.rpc("confirm_order_delivery", {
    p_order_id: id,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : 422;
    throw new HttpError(error.message, status);
  }
  return ok(data);
});
