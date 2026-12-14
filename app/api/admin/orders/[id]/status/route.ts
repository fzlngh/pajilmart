import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { orderStatusSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

async function idFromRequest(context: RouteContext): Promise<string> {
  return (await context.params).id;
}

export const POST = withRoute(async (req: NextRequest, context: RouteContext) => {
  const ctx = await authorize(req, "admin.orders");
  const id = await idFromRequest(context);
  const body = await parseBody(req, orderStatusSchema);

  const { data: before, error: lookupError } = await ctx.admin
    .from("orders")
    .select("order_number, order_status, fulfillment_type")
    .eq("id", id)
    .maybeSingle();
  if (lookupError) throw new HttpError(lookupError.message, 500);
  if (!before) throw new HttpError("Order not found", 404);
  if (
    before.fulfillment_type === "delivery" &&
    ["DELIVERED", "COMPLETED"].includes(body.order_status)
  ) {
    throw new HttpError("Pelanggan harus mengonfirmasi penerimaan paket.", 422);
  }
  if (
    before.fulfillment_type === "delivery" &&
    before.order_status === "PROCESSING" &&
    body.order_status !== "SHIPPED" &&
    body.order_status !== "CANCELLED"
  ) {
    throw new HttpError("Pesanan delivery harus ditandai dikirim oleh admin.", 422);
  }

  // update_order_status() checks is_staff() via auth.uid(), so call it with
  // the authenticated user's client instead of the service-role client.
  const { error } = await ctx.userClient.rpc("update_order_status", {
    p_order_id: id,
    p_status: body.order_status,
  });
  if (error) throw new HttpError(error.message, 422);

  await ctx.admin.from("audit_logs").insert({
    actor_id: ctx.userId,
    action: "order.status",
    entity: "orders",
    entity_id: id,
    before_data: before,
    after_data: { order_status: body.order_status, notes: body.notes ?? null },
  });

  return ok({ ok: true });
});
